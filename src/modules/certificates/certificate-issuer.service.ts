// src/modules/certificates/certificate-issuer.service.ts
import { Injectable, Logger, NotFoundException, ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { NotificationService } from '../notifications/notification.service';
import { AuditService } from '../../common/services/audit.service';
import { CertificateIdService } from './certificate-id.service';
import { CertificatePdfService, CertRenderData } from './certificate-pdf.service';
import { centralAppUrl } from '../../common/tenant-url';
import { workspaceTimeZone } from '../../common/workspace-time-zone';
import { CertificateRequestsService, CertOutcome } from './certificate-requests.service';

/**
 * Public verify link printed on certificates: the learner app's /verify/<id> page,
 * served on app. (e.g. https://app.elevityhub.com). CERT_VERIFY_BASE_URL overrides it.
 * The marketing site (elevityhub.com) has no verify page.
 */
export function certificateVerificationUrl(certId: string): string {
  const base = (process.env.CERT_VERIFY_BASE_URL || centralAppUrl()).replace(/\/+$/, '');
  return `${base}/verify/${certId}`;
}

interface CertRow {
  id: string; certificate_id_text: string; user_id: string; course_id: string;
  template_id: string; template_version: number; signatory_id: string;
  signatory_snapshot: { full_name: string; designation: string; signature_storage_key: string | null };
  learner_name_snapshot: string; learner_designation_snapshot: string | null;
  course_title_snapshot: string; tenant_name_snapshot: string;
  issued_at: string; expires_at: string | null; status: string; primary_color_hex: string;
}

/** Issues, re-issues, and revokes certificates + keeps the public verification index in sync. */
@Injectable()
export class CertificateIssuerService {
  private readonly logger = new Logger(CertificateIssuerService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly notifications: NotificationService,
    private readonly idSvc: CertificateIdService,
    private readonly pdf: CertificatePdfService,
    private readonly audit: AuditService,
    private readonly requests: CertificateRequestsService,
  ) {}

  verificationUrl(certId: string): string { return certificateVerificationUrl(certId); }

  /**
   * Called from the enrolment rollup when a course completes, and by the retries (LF6).
   * Never throws: issuing runs in its own savepoint, so a failure undoes only the
   * certificate part and the learner's completion is always saved. The outcome is kept
   * in certificate_requests, so a certificate that could not be issued is retried.
   */
  async issueForCompletedEnrolment(m: EntityManager, enrolmentId: string): Promise<CertOutcome> {
    let outcome: CertOutcome;
    await m.query('SAVEPOINT cert_issue');
    try {
      outcome = await this.tryIssue(m, enrolmentId);
      await m.query('RELEASE SAVEPOINT cert_issue');
    } catch (e) {
      await m.query('ROLLBACK TO SAVEPOINT cert_issue');
      const error = (e as Error).message;
      this.logger.error(`Certificate issue failed for enrolment ${enrolmentId}: ${error}`);
      outcome = { status: 'failed', reason: 'error', error };
    }
    if (outcome.status === 'waiting') this.logger.warn(`No active signatory: certificate waiting for enrolment ${enrolmentId}`);

    await m.query('SAVEPOINT cert_record');
    try {
      await this.requests.record(m, enrolmentId, outcome);
      await m.query('RELEASE SAVEPOINT cert_record');
    } catch (e) {
      await m.query('ROLLBACK TO SAVEPOINT cert_record');
      this.logger.error(`Certificate request record failed for enrolment ${enrolmentId}: ${(e as Error).message}`);
    }
    return outcome;
  }

  private async tryIssue(m: EntityManager, enrolmentId: string): Promise<CertOutcome> {
    const enr = (await m.query(
      `SELECT e.id, e.user_id, e.course_id, e.expires_at, c.title course_title, c.issues_certificate,
              c.certificate_signatory_override_id,
              c.certificate_template_override_title, c.certificate_template_override_subtitle
       FROM enrolments e JOIN courses c ON c.id = e.course_id WHERE e.id = $1`,
      [enrolmentId],
    ))[0];
    if (!enr || enr.issues_certificate === false) return { status: 'none' };

    const dup = (await m.query(`SELECT id FROM certificates WHERE enrolment_id = $1 LIMIT 1`, [enrolmentId]))[0];
    if (dup) return { status: 'issued', certificateId: dup.id };

    const schema = (await m.query(`SELECT current_schema() s`))[0].s as string;
    const tenant = (await m.query(
      `SELECT id, name, certificates_enabled FROM public.tenants WHERE schema_name = $1 LIMIT 1`,
      [schema],
    ))[0];
    if (!tenant || tenant.certificates_enabled === false) return { status: 'none' };

    // Seeded with every workspace, so a missing template is our side, not the admin's.
    const tmpl = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
    if (!tmpl) return { status: 'failed', reason: 'no_template' };

    const sig = await this.resolveSignatory(m, enr.certificate_signatory_override_id, tmpl.default_signatory_id);
    if (!sig) return { status: 'waiting', reason: 'no_signatory' };

    const user = (await m.query(`SELECT name, designation FROM users WHERE id = $1`, [enr.user_id]))[0];
    const certId = await this.idSvc.next(m);
    const issuedAt = new Date();
    // OP178: the certificate ends with the training: the enrolment's end date, set at completion
    // (completion + Validity then). A certificate issued later, or after Validity changed, keeps it.
    const expiresAt = enr.expires_at ? new Date(enr.expires_at) : null;
    const title = enr.certificate_template_override_title || tmpl.title;
    const subtitle = enr.certificate_template_override_subtitle ?? tmpl.subtitle;
    const snapshot = { full_name: sig.full_name, designation: sig.designation, signature_storage_key: sig.signature_storage_key };

    const inserted = (await m.query(
      `INSERT INTO certificates
        (certificate_id, certificate_id_text, enrolment_id, user_id, course_id, certificate_type,
         template_id, template_version, signatory_id, signatory_snapshot,
         learner_name_snapshot, learner_designation_snapshot, course_title_snapshot, tenant_name_snapshot,
         issued_at, expires_at, status)
       VALUES ($1,$1,$2,$3,$4,'completion',$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,'active')
       RETURNING id`,
      [certId, enrolmentId, enr.user_id, enr.course_id, tmpl.id, tmpl.version, sig.id, JSON.stringify(snapshot),
        user?.name ?? 'Learner', user?.designation ?? null, enr.course_title, tenant.name, issuedAt, expiresAt],
    ))[0];

    await this.renderAndStore(m, {
      id: inserted.id, certificate_id_text: certId, user_id: enr.user_id, course_id: enr.course_id,
      template_id: tmpl.id, template_version: tmpl.version, signatory_id: sig.id, signatory_snapshot: snapshot,
      learner_name_snapshot: user?.name ?? 'Learner', learner_designation_snapshot: user?.designation ?? null,
      course_title_snapshot: enr.course_title, tenant_name_snapshot: tenant.name,
      issued_at: issuedAt.toISOString(), expires_at: expiresAt ? expiresAt.toISOString() : null,
      status: 'active', primary_color_hex: tmpl.primary_color_hex,
    }, title, subtitle, tmpl.secondary_line);

    await this.syncIndex(m, certId, schema, 'active', expiresAt);

    await this.notifications.create(m, {
      userId: enr.user_id, eventKey: 'certificate_issued',
      title: 'Certificate earned',
      body: `You earned a certificate for ${enr.course_title}.`,
      icon: 'award', priority: 'high',
      actionUrl: `/certificates/${certId}`, actionLabel: 'View certificate',
      metadata: { certificate_id_text: certId, course_id: enr.course_id, course_title: enr.course_title },
    });
    return { status: 'issued', certificateId: inserted.id };
  }

  private async resolveSignatory(m: EntityManager, overrideId: string | null, defaultId: string | null) {
    if (overrideId) {
      const o = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1 AND archived_at IS NULL`, [overrideId]))[0];
      if (o) return o;
    }
    if (defaultId) {
      const d = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1 AND archived_at IS NULL`, [defaultId]))[0];
      if (d) return d;
    }
    return null;
  }

  /** Build render data + generate PDF/preview + persist storage_path. */
  private async renderAndStore(m: EntityManager, row: CertRow, title: string, subtitle: string | null, secondary: string | null): Promise<void> {
    const tmplColor = (await m.query(`SELECT primary_color_hex FROM certificate_templates LIMIT 1`))[0]?.primary_color_hex ?? '#0F172A';
    // Tenant branding logo (Settings → Branding) — rendered top-left when set.
    const logoKey = ((await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0]?.k as string | null) ?? null;
    const data: CertRenderData = {
      certificateIdText: row.certificate_id_text, title, subtitle, secondaryLine: secondary,
      learnerName: row.learner_name_snapshot, courseTitle: row.course_title_snapshot,
      issuedAt: new Date(row.issued_at), expiresAt: row.expires_at ? new Date(row.expires_at) : null,
      signatoryName: row.signatory_snapshot.full_name, signatoryDesignation: row.signatory_snapshot.designation,
      signatureImagePath: row.signatory_snapshot.signature_storage_key,
      logoImagePath: logoKey,
      primaryColorHex: tmplColor, tenantName: row.tenant_name_snapshot,
      verificationUrl: this.verificationUrl(row.certificate_id_text),
      timeZone: await workspaceTimeZone(m), // OP224
    };
    const { pdfPath, size } = await this.pdf.generateAll(data);
    await m.query(`UPDATE certificates SET storage_path = $2, pdf_storage_key = $3, pdf_generated_at = now() WHERE id = $1`, [row.id, pdfPath, pdfPath]);
    void size;
  }

  /** SEC93 (L8): the public verify row is only ever changed by the workspace that owns it. */
  private async syncIndex(m: EntityManager, certId: string, schema: string, status: string, expiresAt: Date | null): Promise<void> {
    const rows = (await m.query(
      `INSERT INTO public.certificate_verification_index (certificate_id_text, tenant_schema, status, expires_at, updated_at)
       VALUES ($1,$2,$3,$4, now())
       ON CONFLICT (certificate_id_text) DO UPDATE SET status = EXCLUDED.status, expires_at = EXCLUDED.expires_at, updated_at = now()
       WHERE public.certificate_verification_index.tenant_schema = EXCLUDED.tenant_schema
       RETURNING certificate_id_text`,
      [certId, schema, status, expiresAt],
    )) as unknown[];
    if (!rows.length) this.logger.warn(`Certificate ${certId}: its public verify row belongs to another workspace; not changed`);
  }

  // ---- reissue / revoke (admin) ---------------------------------------------

  async reissue(certId: string, body: { reason: string; notify_learner?: boolean }) {
    return this.tenantDb.runInTenant(async (m) => {
      const cert = (await m.query(`SELECT * FROM certificates WHERE certificate_id_text = $1 OR id::text = $1 LIMIT 1`, [certId]))[0];
      if (!cert) throw notFound();
      if (cert.status === 'revoked') throw conflict('certificate_revoked', 'Cannot re-issue a revoked certificate.');

      const tmpl = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
      const course = (await m.query(`SELECT title, certificate_signatory_override_id, certificate_template_override_title, certificate_template_override_subtitle FROM courses WHERE id = $1`, [cert.course_id]))[0];
      const sig = await this.resolveSignatory(m, course?.certificate_signatory_override_id, tmpl?.default_signatory_id);
      if (!sig) throw conflict('no_default_signatory', 'No active default signatory to re-issue under.');
      const user = (await m.query(`SELECT name, designation FROM users WHERE id = $1`, [cert.user_id]))[0];

      const snapshot = { full_name: sig.full_name, designation: sig.designation, signature_storage_key: sig.signature_storage_key };
      const title = course?.certificate_template_override_title || tmpl.title;
      const subtitle = course?.certificate_template_override_subtitle ?? tmpl.subtitle;

      await m.query(
        `UPDATE certificates SET
           signatory_id=$2, signatory_snapshot=$3::jsonb, signatory_name=$4, signatory_title=$5,
           learner_name_snapshot=$6, learner_designation_snapshot=$7, course_title_snapshot=$8,
           template_id=$9, template_version=$10, reissue_count = reissue_count + 1, last_reissued_at = now()
         WHERE id = $1`,
        [cert.id, sig.id, JSON.stringify(snapshot), sig.full_name, sig.designation,
          user?.name ?? cert.learner_name_snapshot, user?.designation ?? null, course?.title ?? cert.course_title_snapshot,
          tmpl.id, tmpl.version],
      );

      const refreshed = (await m.query(`SELECT * FROM certificates WHERE id = $1`, [cert.id]))[0];
      await this.renderAndStore(m, this.toRow(refreshed), title, subtitle, tmpl.secondary_line);

      if (body.notify_learner) {
        await this.notifications.create(m, {
          userId: cert.user_id, eventKey: 'certificate_reissued',
          title: 'Certificate re-issued', body: `Your certificate for ${course?.title ?? cert.course_title_snapshot} has been re-issued.`,
          icon: 'award', actionUrl: `/certificates/${cert.certificate_id_text}`, actionLabel: 'View certificate',
          metadata: { certificate_id_text: cert.certificate_id_text, course_id: cert.course_id },
        });
      }

      await this.audit.logWith(m, {
        action: 'certificate.reissued', category: 'certificate', entityType: 'certificate', entityId: cert.id,
        entityLabel: cert.certificate_id_text,
        details: { reason: body.reason, learner: refreshed.learner_name_snapshot, course: refreshed.course_title_snapshot },
      });

      const final = (await m.query(`SELECT * FROM certificates WHERE id = $1`, [cert.id]))[0];
      return {
        certificate_id_text: final.certificate_id_text,
        reissue_count: final.reissue_count,
        last_reissued_at: final.last_reissued_at ? new Date(final.last_reissued_at).toISOString() : null,
        new_learner_name_snapshot: final.learner_name_snapshot,
        new_signatory_snapshot: { full_name: sig.full_name, designation: sig.designation },
        pdf_status: 'ready',
      };
    });
  }

  async revoke(certId: string, body: { reason: string }, actorId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const cert = (await m.query(`SELECT * FROM certificates WHERE certificate_id_text = $1 OR id::text = $1 LIMIT 1`, [certId]))[0];
      if (!cert) throw notFound();
      if (cert.status === 'revoked') throw conflict('certificate_already_revoked', 'Certificate is already revoked.');

      await m.query(
        `UPDATE certificates SET status='revoked', is_revoked=true, revoked_at=now(), revoked_by=$2,
           revoked_reason=$3, storage_path=NULL WHERE id=$1`,
        [cert.id, actorId, body.reason],
      );
      if (cert.storage_path) await this.pdf.remove(cert.storage_path);
      await this.pdf.remove(this.pdf.previewPath(cert.certificate_id_text));

      const schema = (await m.query(`SELECT current_schema() s`))[0].s as string;
      await this.syncIndex(m, cert.certificate_id_text, schema, 'revoked', cert.expires_at);

      await this.audit.logWith(m, {
        action: 'certificate.revoked', category: 'certificate', entityType: 'certificate', entityId: cert.id,
        entityLabel: cert.certificate_id_text,
        details: { reason: body.reason, learner: cert.learner_name_snapshot, course: cert.course_title_snapshot },
      });

      return {
        id: cert.id, certificate_id_text: cert.certificate_id_text, status: 'revoked',
        revoked_at: new Date().toISOString(), revoked_by: actorId, revocation_reason: body.reason,
      };
    });
  }

  private toRow(c: Record<string, unknown>): CertRow {
    return {
      id: c.id as string, certificate_id_text: c.certificate_id_text as string, user_id: c.user_id as string,
      course_id: c.course_id as string, template_id: c.template_id as string, template_version: c.template_version as number,
      signatory_id: c.signatory_id as string, signatory_snapshot: c.signatory_snapshot as CertRow['signatory_snapshot'],
      learner_name_snapshot: c.learner_name_snapshot as string, learner_designation_snapshot: c.learner_designation_snapshot as string | null,
      course_title_snapshot: c.course_title_snapshot as string, tenant_name_snapshot: c.tenant_name_snapshot as string,
      issued_at: (c.issued_at as Date).toISOString ? (c.issued_at as Date).toISOString() : String(c.issued_at),
      expires_at: c.expires_at ? ((c.expires_at as Date).toISOString ? (c.expires_at as Date).toISOString() : String(c.expires_at)) : null,
      status: c.status as string, primary_color_hex: '#0F172A',
    };
  }
}

function notFound() { return new NotFoundException({ error: { code: 'certificate_not_found', message: 'Certificate not found.' } }); }
function conflict(code: string, message: string) { return new ConflictException({ error: { code, message } }); }
