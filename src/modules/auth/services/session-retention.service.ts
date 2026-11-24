// src/modules/auth/services/session-retention.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';

/**
 * How long an ended sign-in session row is kept (OP101, user 2026-11-24: 90 days).
 * Ended = signed out / revoked (revoked_at) or run out (expires_at), whichever came first.
 * Live sessions are never touched. The sign-in itself stays in the audit log (AUDIT_KEEP).
 */
export const SESSION_KEEP_DAYS = 90;

/** Nightly clean-up of ended sessions older than SESSION_KEEP_DAYS, in every workspace. */
@Injectable()
export class SessionRetentionService {
  private readonly logger = new Logger(SessionRetentionService.name);
  private running = false;

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  @Cron('35 3 * * *', { name: 'session-retention' })
  async run(): Promise<{ removed: number }> {
    const totals = { removed: 0 };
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
          totals.removed += await this.cleanWorkspace(schema);
        } catch (err) {
          this.logger.error(`[${schema}] session retention failed: ${(err as Error).message}`);
        }
      }
      if (totals.removed) this.logger.log(`Session retention: ${totals.removed} ended sessions removed`);
    } finally {
      this.running = false;
    }
    return totals;
  }

  async cleanWorkspace(schema: string): Promise<number> {
    return this.tenantDb.runInSchema(schema, async (m) =>
      this.deleted(
        await m.query(
          // LEAST skips NULL: a never-revoked session counts from its expires_at.
          `DELETE FROM sessions WHERE LEAST(revoked_at, expires_at) < now() - make_interval(days => $1)`,
          [SESSION_KEEP_DAYS],
        ),
      ),
    );
  }

  /** TypeORM answers a DELETE with [rows, count]. */
  private deleted(result: unknown): number {
    return Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
  }
}
