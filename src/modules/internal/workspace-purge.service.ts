// src/modules/internal/workspace-purge.service.ts
//
// Nightly purge of deleted workspaces (BP-2.2, Q1 a). A workspace deleted by
// the marketing API is blocked at once; DELETED_PURGE_DAYS later (default 7)
// this job removes its files, drops its schema and frees its name in the LMS.
// Files go first: if any file can't be removed the schema (which holds the
// file list) is kept and the next run tries again. Bunny videos (lesson videos
// and every upload ticket) are handed to the clean-up queue (LF73), which lives
// in public and keeps retrying after the schema is gone.
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { promises as fs } from 'fs';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { queueBunnyCleanup } from '../../common/bunny-cleanup-queue';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

type DueRow = { id: string; subdomain: string; schema_name: string };

export interface PurgeResult {
  id: string;
  purged: boolean;
  files: number;
  videos: number;
  failed: number;
}

@Injectable()
export class WorkspacePurgeService {
  private readonly logger = new Logger(WorkspacePurgeService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly storage: BunnyStorageService,
    private readonly stream: BunnyStreamService,
  ) {}

  @Cron('0 4 * * *', { name: 'deleted-workspace-purge' })
  async purgeDue(): Promise<PurgeResult[]> {
    if (this.running) return [];
    this.running = true;
    try {
      const due: DueRow[] = await this.tenantDb.runInSchema('public', (m) =>
        m.query(
          `SELECT id, subdomain, schema_name FROM public.tenants
            WHERE status = 'deleted' AND purged_at IS NULL AND purge_after IS NOT NULL AND purge_after <= now()
            ORDER BY purge_after`,
        ),
      );
      const out: PurgeResult[] = [];
      for (const t of due) {
        try {
          out.push(await this.purge(t));
        } catch (err) {
          // One broken workspace must not stop the rest; it is retried next night.
          this.logger.error(`[${t.subdomain}] purge failed: ${(err as Error).message}`);
          out.push({ id: t.id, purged: false, files: 0, videos: 0, failed: 1 });
        }
      }
      return out;
    } finally {
      this.running = false;
    }
  }

  private async purge(t: DueRow): Promise<PurgeResult> {
    const schema = t.schema_name;
    const [exists] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [schema]),
    );
    const { files, videos } = exists ? await this.collect(schema) : { files: [], videos: [] };

    let failed = 0;
    for (const f of files) if (!(await this.removeFile(f))) failed++;
    // Folders written by tenant id / schema name (lesson uploads, branding).
    for (const folder of [`t/${t.id}`, `branding/${schema}`]) if (!(await this.storage.removeFolder(folder))) failed++;

    if (failed) {
      this.logger.warn(`[${t.subdomain}] purge waits: ${failed} file(s) could not be removed; retrying next run`);
      return { id: t.id, purged: false, files: files.length, videos: videos.length, failed };
    }

    // The tombstone name has an underscore, which no real workspace name can have.
    const tombstone = `x_${t.id.replace(/-/g, '')}`;
    await this.tenantDb.runInSchema('public', async (m) => {
      // LF73: the queue deletes the videos later, even while Bunny is down today.
      await queueBunnyCleanup(m, videos.map((videoId) => ({ videoId, schema, lessonId: null, reason: 'workspace_deleted' as const })));
      await m.query(`DELETE FROM public.bunny_video_lessons WHERE schema_name = $1`, [schema]);
      await m.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await m.query(`DELETE FROM public.user_directory WHERE tenant_id = $1`, [t.id]);
      await m.query(`DELETE FROM public.identity_trusted_devices WHERE tenant_id = $1`, [t.id]);
      await m.query(`DELETE FROM public.certificate_registry WHERE tenant_id = $1`, [t.id]);
      await m.query(`DELETE FROM public.certificate_verification_index WHERE tenant_schema = $1`, [schema]);
      await m.query(`DELETE FROM public.certificate_id_counters WHERE tenant_schema = $1`, [schema]);
      await m.query(
        `UPDATE public.tenants
            SET purged_at = now(), deleted_name = subdomain, subdomain = $2, schema_name = $2, updated_at = now()
          WHERE id = $1`,
        [t.id, tombstone],
      );
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.purged', 'tenant', $1, $1, $2)`,
        [t.id, JSON.stringify({ name: t.subdomain, files: files.length, videos: videos.length })],
      );
    });
    this.logger.log(`[${t.subdomain}] purged: schema dropped, ${files.length} file(s), ${videos.length} video(s) queued for deletion`);
    return { id: t.id, purged: true, files: files.length, videos: videos.length, failed: 0 };
  }

  /**
   * Every stored file the workspace points to: any column named *storage_key
   * or storage_path (lesson media, uploads, certificate PDFs, signatures,
   * logos), plus each certificate's preview image, plus its Bunny videos.
   */
  private async collect(schema: string): Promise<{ files: string[]; videos: string[] }> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const cols: Array<{ table_name: string; column_name: string }> = await m.query(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = $1 AND (column_name LIKE '%storage\\_key' OR column_name = 'storage_path')`,
        [schema],
      );
      const files = new Set<string>();
      for (const c of cols) {
        const rows: Array<{ k: string | null }> = await m.query(
          `SELECT DISTINCT "${c.column_name}" AS k FROM "${schema}"."${c.table_name}" WHERE "${c.column_name}" IS NOT NULL AND "${c.column_name}" <> ''`,
        );
        for (const r of rows) {
          files.add(r.k!);
          if (/\.pdf$/.test(r.k!) && /certificates?/.test(r.k!)) files.add(r.k!.replace(/\.pdf$/, '-preview.png'));
        }
      }
      const videoTables: Array<{ table_name: string }> = await m.query(
        `SELECT table_name FROM information_schema.columns
          WHERE table_schema = $1 AND column_name IN ('video_provider', 'video_provider_ref')
          GROUP BY table_name HAVING count(*) = 2`,
        [schema],
      );
      const videos = new Set<string>();
      for (const v of videoTables) {
        const rows: Array<{ r: string }> = await m.query(
          `SELECT DISTINCT video_provider_ref AS r FROM "${schema}"."${v.table_name}"
            WHERE video_provider = 'bunny' AND video_provider_ref <> ''`,
        );
        for (const r of rows) videos.add(this.stream.videoIdFromUrl(r.r));
      }
      // Every upload ticket too: replaced and never-finished uploads are Bunny videos as well (LF73).
      const [tickets] = await m.query(`SELECT to_regclass($1) AS t`, [`"${schema}".video_upload_tickets`]);
      if (tickets?.t) {
        const ids: Array<{ id: string }> = await m.query(`SELECT bunny_video_id AS id FROM "${schema}".video_upload_tickets`);
        for (const r of ids) videos.add(r.id);
      }
      return { files: [...files], videos: [...videos].filter(Boolean) };
    });
  }

  /** Bunny key, or a legacy absolute local path (old certificate files). */
  private async removeFile(keyOrPath: string): Promise<boolean> {
    if (keyOrPath.includes('://')) return true; // an outside link, not our storage
    if (keyOrPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(keyOrPath)) {
      await fs.unlink(keyOrPath).catch(() => undefined);
      return true;
    }
    return this.storage.removeChecked(keyOrPath);
  }
}
