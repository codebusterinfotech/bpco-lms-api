// src/modules/enrolments/overdue.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';

/**
 * Keeps `enrolments.is_overdue` true to the clock (LF2). Reports, My Team and the
 * dashboard all read this flag, so without this job an enrolment only became
 * overdue if someone happened to save its due date after it had passed.
 */
@Injectable()
export class OverdueService {
  private readonly logger = new Logger(OverdueService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /** Hourly, so a due date that passes during the day shows the same day. */
  @Cron('5 * * * *', { name: 'enrolment-overdue-sync' })
  async syncAll(): Promise<void> {
    if (this.running) {
      this.logger.warn('Previous overdue run still in progress: skipping this tick.');
      return;
    }
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          const { flagged, cleared } = await this.syncTenant(tenant.schemaName);
          if (flagged || cleared) this.logger.log(`[${tenant.subdomain}] overdue: ${flagged} flagged, ${cleared} cleared`);
        } catch (err) {
          // One broken tenant schema must not stop the rest.
          this.logger.error(`[${tenant.subdomain}] overdue run failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  /** One tenant schema. Only active enrolments with a past due date are overdue. */
  async syncTenant(schema: string): Promise<{ flagged: number; cleared: number }> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const flagged = await m.query(
        `UPDATE enrolments SET is_overdue = true, overdue_flagged_at = now(), updated_at = now()
          WHERE is_overdue = false AND status = 'active' AND due_date < now()
          RETURNING id`,
      );
      const cleared = await m.query(
        `UPDATE enrolments SET is_overdue = false, overdue_flagged_at = NULL, updated_at = now()
          WHERE is_overdue = true AND (status <> 'active' OR due_date IS NULL OR due_date >= now())
          RETURNING id`,
      );
      return { flagged: this.rowCount(flagged), cleared: this.rowCount(cleared) };
    });
  }

  /** `m.query` on an UPDATE ... RETURNING gives [rows, count] on Postgres. */
  private rowCount(result: unknown): number {
    if (!Array.isArray(result)) return 0;
    return Array.isArray(result[0]) ? (result[0] as unknown[]).length : result.length;
  }
}
