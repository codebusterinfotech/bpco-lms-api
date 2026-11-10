// src/modules/certificates/certificate-retry.service.ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { getTenantSchemaOrThrow } from '../../common/context/async-context';
import { TeamAlertService } from '../../common/services/team-alert.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { CertificateRequestsService } from './certificate-requests.service';

/** A certificate still failing on our side after this long is sent to the team. */
const ALERT_AFTER_DAYS = 3;

/** On app close, wait at most this long for background runs to finish. */
const SHUTDOWN_WAIT_MS = 10_000;

/**
 * LF6 (DEC-69): issues the certificates kept in certificate_requests. Started in the
 * background when an admin fixes the cause (signatory, default, course signatory),
 * and once a day as a backup for everything still waiting or failed.
 *
 * Each certificate gets its own transaction with the enrolment row locked, so one
 * failure never stops the rest and a run racing the learner's own completion (or
 * another run) cannot issue two certificates.
 */
@Injectable()
export class CertificateRetryService implements OnModuleDestroy {
  private readonly logger = new Logger(CertificateRetryService.name);
  /** Schemas with a run in progress (one at a time per schema). */
  private readonly running = new Map<string, Promise<void>>();
  private dailyRunning = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly issuer: CertificateIssuerService,
    private readonly requests: CertificateRequestsService,
    private readonly alerts: TeamAlertService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /**
   * App closing: let background runs (started by kick()) finish before the database
   * and Redis connections close, so a run is never cut off mid-way. Capped at
   * SHUTDOWN_WAIT_MS; runs catch their own errors, so this never throws.
   */
  async onModuleDestroy(): Promise<void> {
    if (this.running.size === 0) return;
    let timer: NodeJS.Timeout | undefined;
    const cap = new Promise<void>((r) => (timer = setTimeout(r, SHUTDOWN_WAIT_MS)));
    await Promise.race([Promise.allSettled([...this.running.values()]), cap]);
    clearTimeout(timer);
  }

  /** After an admin fix: issue this workspace's waiting certificates without holding up the save. */
  kick(): void {
    void this.runSchema(getTenantSchemaOrThrow(), true);
  }

  /** True while waiting certificates are being issued for this workspace (admin notice A4). */
  isRunning(schema: string): boolean {
    return this.running.has(schema);
  }

  /** One run for one schema; a second call while one runs joins it. */
  runSchema(schema: string, onlyWaiting: boolean): Promise<void> {
    const current = this.running.get(schema);
    if (current) return current;
    const run = this.retrySchema(schema, onlyWaiting).finally(() => this.running.delete(schema));
    this.running.set(schema, run);
    return run;
  }

  private async retrySchema(schema: string, onlyWaiting: boolean): Promise<void> {
    try {
      for (const enrolmentId of await this.requests.open(schema, onlyWaiting)) {
        await this.tenantDb.runInSchema(schema, async (m) => {
          await m.query(`SELECT 1 FROM enrolments WHERE id = $1 FOR UPDATE`, [enrolmentId]);
          const req = (await m.query(`SELECT status FROM certificate_requests WHERE enrolment_id = $1`, [enrolmentId]))[0];
          if (!req || req.status === 'issued') return;
          await this.issuer.issueForCompletedEnrolment(m, enrolmentId);
        });
      }
      await this.tenantDb.runInSchema(schema, (m) => this.requests.clearNoticeIfNothingWaits(m));
    } catch (err) {
      this.logger.error(`[${schema}] certificate retry failed: ${(err as Error).message}`);
    }
  }

  /** Daily at 04:00 UTC (9:30 AM IST): the backup retry for every workspace, then the team alert. */
  @Cron('0 4 * * *', { name: 'certificate-retry', timeZone: 'UTC' })
  async daily(): Promise<void> {
    if (this.dailyRunning) {
      this.logger.warn('Previous certificate retry still in progress, skipping this tick.');
      return;
    }
    this.dailyRunning = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        await this.runSchema(tenant.schemaName, false);
        await this.alertLongFailures(tenant.schemaName, tenant.subdomain);
      }
    } finally {
      this.dailyRunning = false;
    }
  }

  /** Answer 3a: one ntfy alert per workspace for certificates still failing after 3 days. */
  private async alertLongFailures(schema: string, subdomain: string): Promise<void> {
    try {
      const result: unknown[] = await this.tenantDb.runInSchema(schema, (m) =>
        m.query(
          `UPDATE certificate_requests SET alerted_at = now()
            WHERE status = 'failed' AND alerted_at IS NULL
              AND first_waiting_at < now() - make_interval(days => $1)
            RETURNING enrolment_id, reason, last_error`,
          [ALERT_AFTER_DAYS],
        ),
      );
      // `m.query` on an UPDATE ... RETURNING gives [rows, count] on Postgres.
      const rows = (Array.isArray(result[0]) ? result[0] : result) as Array<{ enrolment_id: string; reason: string; last_error: string | null }>;
      if (!rows.length) return;
      await this.alerts.send(
        `LMS: ${rows.length} certificate(s) failing in ${subdomain}`,
        `${rows.length} certificate(s) in workspace ${subdomain} have failed for more than ${ALERT_AFTER_DAYS} days ` +
          `(retried daily). First: enrolment ${rows[0].enrolment_id}, reason ${rows[0].reason}` +
          (rows[0].last_error ? `, error: ${rows[0].last_error.slice(0, 300)}` : '') +
          `. See certificate_requests in ${schema}.`,
      );
    } catch (err) {
      this.logger.warn(`[${schema}] certificate failure alert check failed: ${(err as Error).message}`);
    }
  }
}
