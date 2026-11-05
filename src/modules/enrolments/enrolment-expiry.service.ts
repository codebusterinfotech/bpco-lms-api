// src/modules/enrolments/enrolment-expiry.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';

/**
 * Ends a completion when the course's validity period has passed (LF5, DEC-106).
 * Completing a course sets `enrolments.expires_at` = completion + validity days; this job then
 * marks the enrolment Expired. Progress is kept; the learner can still open the course read-only.
 * Active (unfinished) enrolments never expire here.
 */
@Injectable()
export class EnrolmentExpiryService {
  private readonly logger = new Logger(EnrolmentExpiryService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /** Hourly, so a completion that expires during the day shows the same day. */
  @Cron('20 * * * *', { name: 'enrolment-expiry' })
  async syncAll(): Promise<void> {
    if (this.running) {
      this.logger.warn('Previous expiry run still in progress: skipping this tick.');
      return;
    }
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          const { expired } = await this.syncTenant(tenant.schemaName);
          if (expired) this.logger.log(`[${tenant.subdomain}] ${expired} completion(s) expired`);
        } catch (err) {
          // One broken tenant schema must not stop the rest.
          this.logger.error(`[${tenant.subdomain}] expiry run failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  /** One tenant schema: completed enrolments past their expires_at become expired. */
  async syncTenant(schema: string): Promise<{ expired: number }> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const res = await m.query(
        `UPDATE enrolments SET status = 'expired', updated_at = now()
          WHERE status = 'completed' AND expires_at IS NOT NULL AND expires_at < now()
          RETURNING id`,
      );
      return { expired: this.rowCount(res) };
    });
  }

  /** `m.query` on an UPDATE ... RETURNING gives [rows, count] on Postgres. */
  private rowCount(result: unknown): number {
    if (!Array.isArray(result)) return 0;
    return Array.isArray(result[0]) ? (result[0] as unknown[]).length : result.length;
  }
}
