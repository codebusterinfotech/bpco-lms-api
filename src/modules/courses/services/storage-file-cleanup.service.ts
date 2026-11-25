// src/modules/courses/services/storage-file-cleanup.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { REPLACED_KEEP_DAYS } from '../../../common/content-retention';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { queueFileCleanup } from '../../../common/storage-file-cleanup-queue';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { retryDelayMinutes } from './bunny-cleanup.service';

/** Queue rows handled per run. */
const BATCH = 50;
/** After this many failed removals the row is `failed` and the team is alerted (same as LF77). */
const MAX_ATTEMPTS = 10;

interface QueueRow {
  storage_key: string;
  schema_name: string | null;
  reason: string;
  attempts: number;
}

/**
 * OP79 (DEC-182): removes Bunny Storage files in public.storage_file_cleanup. Every run:
 *  1. sweep: in each workspace, text pictures left out of the saved text for 7 days are
 *     queued (the other reasons are queued where they happen: a replace, a gallery image
 *     removed, a lesson deleted past its retention days);
 *  2. remove what is due. Safety first: only files in the workspace's own folder, and never
 *     one a live lesson or course still uses (`kept`). On success the row is `done`, and a
 *     text picture's row goes too.
 */
@Injectable()
export class StorageFileCleanupService {
  private readonly logger = new Logger(StorageFileCleanupService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly storage: BunnyStorageService,
    private readonly alerts: TeamAlertService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  @Cron('*/15 * * * *', { name: 'storage-file-cleanup' })
  async run(): Promise<void> {
    if (this.running || !this.storage.configured) return;
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const t of tenants) {
        if (!t.schemaName) continue;
        try {
          await this.sweepIn(t.schemaName);
        } catch (err) {
          // One broken workspace must not stop the rest.
          this.logger.error(`[${t.subdomain}] file clean-up sweep failed: ${(err as Error).message}`);
        }
      }
      const r = await this.deleteDue();
      if (r.deleted || r.failed) this.logger.log(`File clean-up: ${r.deleted} removed, ${r.failed} failed, ${r.kept} kept`);
    } finally {
      this.running = false;
    }
  }

  /** One workspace: queue text pictures left out of the saved text for 7 days. Returns how many. */
  async sweepIn(schema: string): Promise<number> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const rows: Array<{ lesson_id: string; storage_key: string }> = await m.query(
        `SELECT i.lesson_id, i.storage_key FROM lesson_text_images i
          WHERE i.unused_since IS NOT NULL AND i.unused_since < now() - make_interval(days => $1)
            AND NOT EXISTS (SELECT 1 FROM public.storage_file_cleanup c
                             WHERE right(i.storage_key, length(c.storage_key)) = c.storage_key AND c.state <> 'kept')
          LIMIT 500`,
        [REPLACED_KEEP_DAYS],
      );
      return queueFileCleanup(
        m,
        rows.map((r) => ({ stored: r.storage_key, lessonId: r.lesson_id, reason: 'unused_picture' as const, afterDays: 0 })),
      );
    });
  }

  /** Removes the queued files that are due. */
  async deleteDue(): Promise<{ deleted: number; failed: number; kept: number }> {
    const out = { deleted: 0, failed: 0, kept: 0 };
    const due: QueueRow[] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(
        `SELECT storage_key, schema_name, reason, attempts FROM public.storage_file_cleanup
          WHERE state = 'waiting' AND not_before <= now()
          ORDER BY not_before LIMIT ${BATCH}`,
      ),
    );
    for (const row of due) {
      try {
        out[await this.handle(row)]++;
      } catch (err) {
        // A database hiccup on one row: it stays waiting and is tried on the next run.
        this.logger.error(`File clean-up of ${row.storage_key} failed: ${(err as Error).message}`);
      }
    }
    return out;
  }

  private async handle(row: QueueRow): Promise<'deleted' | 'failed' | 'kept'> {
    const key = row.storage_key;
    const tenantId = await this.tenantIdOf(row.schema_name);
    // Only a file in this workspace's own folder is ever removed; a live use keeps it.
    if (!tenantId || !key.startsWith(`t/${tenantId}/`)) {
      await this.setRow(key, `state = 'kept', done_at = now(), last_error = 'not in the workspace folder'`);
      return 'kept';
    }
    if (await this.stillInUse(row.schema_name!, key)) {
      await this.setRow(key, `state = 'kept', done_at = now()`);
      // The file stays for the lesson that uses it; an unused picture row elsewhere is only a
      // leftover reference, so it goes (otherwise the sweep would queue it again every run).
      await this.dropUnusedPictureRows(row.schema_name!, key);
      return 'kept';
    }
    const res = await this.storage.removeResult(key);
    if (res.ok) {
      await this.setRow(key, `state = 'done', done_at = now(), last_error = NULL`);
      // The picture's row goes with its file, so nothing points at a removed file.
      await this.dropUnusedPictureRows(row.schema_name!, key);
      return 'deleted';
    }
    const attempts = row.attempts + 1;
    const error = res.error ?? 'Bunny did not confirm the removal'; // OP31: Bunny's real reason
    if (attempts >= MAX_ATTEMPTS) {
      await this.tenantDb.runInSchema('public', (m) =>
        m.query(`UPDATE public.storage_file_cleanup SET state = 'failed', attempts = $2, last_error = $3 WHERE storage_key = $1`, [key, attempts, error]),
      );
      await this.alerts.send(
        'Bunny file could not be removed',
        `Bunny Storage file ${key} (${row.reason}, ${row.schema_name ?? 'no workspace'}) failed ${attempts} times. ` +
          `Remove it in the Bunny portal, then set its row in public.storage_file_cleanup to done.`,
      );
    } else {
      await this.tenantDb.runInSchema('public', (m) =>
        m.query(
          `UPDATE public.storage_file_cleanup
              SET attempts = $2, last_error = $3, not_before = now() + make_interval(mins => $4)
            WHERE storage_key = $1`,
          [key, attempts, error, retryDelayMinutes(attempts)],
        ),
      );
    }
    return 'failed';
  }

  /**
   * True when a live lesson (not deleted, in a course not deleted) or a live course still
   * points at this file. A text picture counts only while it is in its lesson's saved text.
   * Stored addresses come in several forms (/api/v1/media/<key>, an old CDN address, the
   * bare key), all ending with the key.
   */
  private async stillInUse(schema: string, key: string): Promise<boolean> {
    const rows = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `WITH live AS (
           SELECT l.id FROM lessons l JOIN courses c ON c.id = l.course_id
            WHERE l.deleted_at IS NULL AND c.deleted_at IS NULL
         ), used AS (
           SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT storage_key FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT thumbnail_url FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT video_provider_ref FROM lesson_video WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT storage_key FROM lesson_gallery_images WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT storage_key FROM lesson_text_images WHERE unused_since IS NULL AND lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT f.storage_key FROM file_uploads f JOIN courses c ON c.id = f.course_id WHERE c.deleted_at IS NULL
           UNION ALL SELECT storage_key FROM file_uploads WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT cover_image_url FROM courses WHERE deleted_at IS NULL
           UNION ALL SELECT thumbnail_url FROM courses WHERE deleted_at IS NULL
         )
         SELECT 1 FROM used WHERE k IS NOT NULL AND right(split_part(k, '?', 1), length($1)) = $1 LIMIT 1`,
        [key],
      ),
    );
    return rows.length > 0;
  }

  private async dropUnusedPictureRows(schema: string, key: string): Promise<void> {
    await this.tenantDb.runInSchema(schema, (m) =>
      m.query(`DELETE FROM lesson_text_images WHERE unused_since IS NOT NULL AND right(storage_key, length($1)) = $1`, [key]),
    );
  }

  private async tenantIdOf(schema: string | null): Promise<string | null> {
    if (!schema || !/^[a-z0-9_]+$/.test(schema)) return null;
    const rows: Array<{ id: string }> = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [schema]),
    );
    return rows[0]?.id ?? null;
  }

  private async setRow(key: string, set: string): Promise<void> {
    await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.storage_file_cleanup SET ${set} WHERE storage_key = $1`, [key]));
  }
}
