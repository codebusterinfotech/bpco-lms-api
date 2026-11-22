// src/modules/certificates/certificate-requests.service.ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { IdentityService } from '../../database/identity/identity.service';
import { MailService } from '../../common/services/mail.service';
import { certificatesWaitingMail } from '../../common/services/mail-templates';
import { tenantUrl } from '../../common/tenant-url';

/** What one issuing try ended in. `none` = this enrolment gets no certificate at all. */
export type CertOutcome =
  | { status: 'none' }
  | { status: 'issued'; certificateId: string }
  | { status: 'waiting'; reason: 'no_signatory' }
  | { status: 'failed'; reason: 'no_template' | 'error'; error?: string };

/** What the learner sees on the completion card (no reason is ever sent to them). */
export type LearnerCertState = 'none' | 'preparing' | 'issued';

const NOBODY = '00000000-0000-0000-0000-000000000000';

/** On app close, wait at most this long for background admin emails to finish. */
const SHUTDOWN_WAIT_MS = 10_000;

/**
 * LF6 (DEC-69): the durable record per completed enrolment that should get a
 * certificate (`certificate_requests`), so none is lost silently. Also the one
 * email to the admins when certificates start waiting for a signatory.
 */
@Injectable()
export class CertificateRequestsService implements OnModuleDestroy {
  private readonly logger = new Logger(CertificateRequestsService.name);
  /** OP88: admin emails still being sent in the background. */
  private readonly sending = new Set<Promise<void>>();

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly identities: IdentityService,
    private readonly mail: MailService,
  ) {}

  /**
   * OP88: app closing: let background admin emails finish before the database
   * connection closes, so a send is never cut off mid-way (and never logs after
   * the app has closed). Capped at SHUTDOWN_WAIT_MS; sends catch their own errors.
   */
  async onModuleDestroy(): Promise<void> {
    if (this.sending.size === 0) return;
    let timer: NodeJS.Timeout | undefined;
    const cap = new Promise<void>((r) => (timer = setTimeout(r, SHUTDOWN_WAIT_MS)));
    await Promise.race([Promise.allSettled([...this.sending]), cap]);
    clearTimeout(timer);
  }

  /** Keeps the outcome of one try. `none` removes the row (the course no longer issues one). */
  async record(m: EntityManager, enrolmentId: string, outcome: CertOutcome): Promise<void> {
    if (outcome.status === 'none') {
      await m.query(`DELETE FROM certificate_requests WHERE enrolment_id = $1`, [enrolmentId]);
      return;
    }
    const issued = outcome.status === 'issued';
    await m.query(
      `INSERT INTO certificate_requests
         (enrolment_id, user_id, course_id, status, reason, last_error, tries, first_waiting_at, last_tried_at, issued_at, certificate_id)
       SELECT e.id, e.user_id, e.course_id, $2, $3, $4, 1, CASE WHEN $5 THEN NULL ELSE now() END, now(),
              CASE WHEN $5 THEN now() END, $6
         FROM enrolments e WHERE e.id = $1
       ON CONFLICT (enrolment_id) DO UPDATE SET
         status = EXCLUDED.status, reason = EXCLUDED.reason, last_error = EXCLUDED.last_error,
         tries = certificate_requests.tries + 1, last_tried_at = now(),
         first_waiting_at = CASE WHEN $5 THEN certificate_requests.first_waiting_at
                                 ELSE COALESCE(certificate_requests.first_waiting_at, now()) END,
         issued_at = EXCLUDED.issued_at, certificate_id = EXCLUDED.certificate_id, updated_at = now()`,
      [
        enrolmentId,
        outcome.status,
        issued ? null : outcome.reason,
        outcome.status === 'failed' ? (outcome.error ?? null)?.slice(0, 1000) ?? null : null,
        issued,
        issued ? outcome.certificateId : null,
      ],
    );
    if (outcome.status === 'waiting') {
      // Own savepoint: a problem with the email marker must never lose the record above.
      await m.query('SAVEPOINT cert_notice');
      try {
        await this.noticeAdminsOnce(m);
        await m.query('RELEASE SAVEPOINT cert_notice');
      } catch (err) {
        await m.query('ROLLBACK TO SAVEPOINT cert_notice');
        this.logger.warn(`certificates waiting notice failed: ${(err as Error).message}`);
      }
    }
  }

  /**
   * One email to the workspace admins when certificates start waiting. The marker is
   * claimed in the caller's transaction (so two completions cannot both send it); the
   * email itself goes in the background, never holding up the learner.
   */
  private async noticeAdminsOnce(m: EntityManager): Promise<void> {
    const result: unknown[] = await m.query(
      `UPDATE public.tenants SET certificates_waiting_notified_at = now()
        WHERE schema_name = current_schema() AND certificates_waiting_notified_at IS NULL
        RETURNING name, subdomain, schema_name`,
    );
    // `m.query` on an UPDATE ... RETURNING gives [rows, count] on Postgres.
    const rows = (Array.isArray(result[0]) ? result[0] : result) as Array<{ name: string; subdomain: string; schema_name: string }>;
    const row = rows[0];
    if (!row) return;
    const send = this.sendWaitingMail(row.schema_name, row.name, tenantUrl(row.subdomain, '/admin/settings/certificates'))
      .finally(() => this.sending.delete(send));
    this.sending.add(send);
  }

  private async sendWaitingMail(schema: string, workspace: string, link: string): Promise<void> {
    try {
      const emails = await this.identities.workspaceAdminEmails(schema, NOBODY);
      for (const to of emails) await this.mail.send({ to, ...certificatesWaitingMail(workspace, link) });
    } catch (err) {
      this.logger.warn(`certificates waiting email failed for ${schema}: ${(err as Error).message}`);
    }
  }

  /** Clears the email marker once nothing waits any more, so a later problem warns again. */
  async clearNoticeIfNothingWaits(m: EntityManager): Promise<void> {
    await m.query(
      `UPDATE public.tenants SET certificates_waiting_notified_at = NULL
        WHERE schema_name = current_schema() AND certificates_waiting_notified_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM certificate_requests WHERE status = 'waiting')`,
    );
  }

  /** Counts for the admin Certificates page notice. */
  async counts(m: EntityManager): Promise<{ waiting: number; failed: number }> {
    const r = (await m.query(
      `SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
              count(*) FILTER (WHERE status = 'failed')::int  AS failed
         FROM certificate_requests`,
    ))[0];
    return { waiting: r?.waiting ?? 0, failed: r?.failed ?? 0 };
  }

  /** The learner's view: issued, being prepared (waiting or failed), or no certificate. */
  async learnerState(m: EntityManager, enrolmentId: string): Promise<LearnerCertState> {
    const cert = await m.query(`SELECT 1 FROM certificates WHERE enrolment_id = $1 AND status = 'active' LIMIT 1`, [enrolmentId]);
    if (cert.length) return 'issued';
    const req = (await m.query(`SELECT status FROM certificate_requests WHERE enrolment_id = $1`, [enrolmentId]))[0];
    return req && req.status !== 'issued' ? 'preparing' : 'none';
  }

  /** Every enrolment still to be issued in one schema, oldest first. */
  async open(schema: string, onlyWaiting: boolean): Promise<string[]> {
    const rows = (await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `SELECT enrolment_id FROM certificate_requests
          WHERE status = 'waiting' OR (status = 'failed' AND NOT $1)
          ORDER BY first_waiting_at NULLS FIRST, created_at`,
        [onlyWaiting],
      ),
    )) as Array<{ enrolment_id: string }>;
    return rows.map((r) => r.enrolment_id);
  }
}
