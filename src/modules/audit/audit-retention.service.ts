// src/modules/audit/audit-retention.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

/**
 * How long audit rows are kept (OP71, DEC-186, user a; "later we reduce it if needed").
 * Changes are few and useful for long; sign-ins are many and mostly useful for months
 * (still above the 180 days CERT-In asks for).
 */
export const AUDIT_KEEP = {
  changesMonths: 24,
  signInsMonths: 12,
  platformSignInsMonths: 12,
} as const;

/** Nightly clean-up of audit rows older than their keep time, in every workspace and our platform log. */
@Injectable()
export class AuditRetentionService {
  private readonly logger = new Logger(AuditRetentionService.name);
  private running = false;

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  @Cron('40 3 * * *', { name: 'audit-retention' })
  async run(): Promise<{ changes: number; signIns: number; platform: number }> {
    const totals = { changes: 0, signIns: 0, platform: 0 };
    if (this.running) return totals;
    this.running = true;
    try {
      // Only schemas that exist: a deleted workspace may already be purged.
      const schemas: Array<{ schema_name: string }> = await this.tenantDb.runInSchema('public', (m) =>
        m.query(
          `SELECT t.schema_name FROM public.tenants t
             JOIN information_schema.schemata s ON s.schema_name = t.schema_name`,
        ),
      );
      for (const { schema_name: schema } of schemas) {
        try {
          const { changes, signIns } = await this.cleanWorkspace(schema);
          totals.changes += changes;
          totals.signIns += signIns;
        } catch (err) {
          this.logger.error(`[${schema}] audit retention failed: ${(err as Error).message}`);
        }
      }
      totals.platform = await this.tenantDb.runInSchema('public', async (m) =>
        this.deleted(
          await m.query(
            `DELETE FROM public.platform_sign_in_events WHERE occurred_at < now() - make_interval(months => $1)`,
            [AUDIT_KEEP.platformSignInsMonths],
          ),
        ),
      );
      if (totals.changes || totals.signIns || totals.platform) {
        this.logger.log(`Audit retention: ${totals.changes} change rows, ${totals.signIns} sign-in rows, ${totals.platform} platform rows removed`);
      }
    } finally {
      this.running = false;
    }
    return totals;
  }

  async cleanWorkspace(schema: string): Promise<{ changes: number; signIns: number }> {
    return this.tenantDb.runInSchema(schema, async (m) => ({
      changes: this.deleted(
        await m.query(`DELETE FROM audit_logs WHERE created_at < now() - make_interval(months => $1)`, [AUDIT_KEEP.changesMonths]),
      ),
      signIns: this.deleted(
        await m.query(`DELETE FROM sign_in_events WHERE occurred_at < now() - make_interval(months => $1)`, [AUDIT_KEEP.signInsMonths]),
      ),
    }));
  }

  /** TypeORM answers a DELETE with [rows, count]. */
  private deleted(result: unknown): number {
    return Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
  }
}
