// src/modules/reports/report-export-cleanup.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { promises as fs } from 'fs';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

/**
 * SEC42: report and certificate exports hold other people's data and are offered for
 * 7 days. Once a day the files of expired exports are deleted in every workspace, and
 * the row is marked expired with no file left, so nothing is kept past its time.
 */
@Injectable()
export class ReportExportCleanupService {
  private readonly logger = new Logger(ReportExportCleanupService.name);
  private running = false;

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** Daily at 03:50, off-peak, after the other nightly jobs. */
  @Cron('50 3 * * *', { name: 'report-export-cleanup' })
  async run(): Promise<{ deleted: number; failed: number }> {
    if (this.running) return { deleted: 0, failed: 0 }; // a long run never overlaps the next
    this.running = true;
    const totals = { deleted: 0, failed: 0 };
    try {
      const tenants: Array<{ schema_name: string; subdomain: string }> = await this.tenantDb.runInSchema('public', (m) =>
        m.query(`SELECT schema_name, subdomain FROM public.tenants WHERE deleted_at IS NULL AND schema_name IS NOT NULL`),
      );
      for (const t of tenants) {
        try {
          const r = await this.cleanTenant(t.schema_name);
          totals.deleted += r.deleted;
          totals.failed += r.failed;
          if (r.deleted || r.failed) this.logger.log(`[${t.subdomain}] export cleanup: ${r.deleted} deleted, ${r.failed} failed`);
        } catch (err) {
          this.logger.error(`[${t.subdomain}] export cleanup failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
    return totals;
  }

  /** Deletes the files of this workspace's expired exports; a file that is already gone counts as deleted. */
  async cleanTenant(schema: string): Promise<{ deleted: number; failed: number }> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const rows: Array<{ id: string; file_path: string }> = await m.query(
        `SELECT id, file_path FROM report_exports WHERE file_path IS NOT NULL AND expires_at < now()`,
      );
      const out = { deleted: 0, failed: 0 };
      for (const row of rows) {
        try {
          await fs.unlink(row.file_path);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
            out.failed++; // kept for the next run
            continue;
          }
        }
        await m.query(`UPDATE report_exports SET status='expired', file_path=NULL WHERE id=$1`, [row.id]);
        out.deleted++;
      }
      return out;
    });
  }
}
