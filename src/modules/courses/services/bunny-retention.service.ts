// src/modules/courses/services/bunny-retention.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { mediaKeyOf } from '../../../common/media-url';

/** Fallback when a tenant row predates the setting. Mirrors the column default. */
const DEFAULT_RETENTION_DAYS = 30;

interface ExpiredVideo {
  lesson_id: string;
  video_provider_ref: string;
  deleted_at: Date;
}

/**
 * Deletes Bunny Stream assets belonging to lessons that have been soft-deleted
 * for longer than the tenant's `bunny_video_delete_after_days`.
 *
 * The delay is the whole point: a deleted lesson stays restorable, and its video
 * must still exist for that restore to be worth anything. Only once the window
 * lapses does the remote asset go — which is also what stops Bunny filling up
 * with videos nobody can reach.
 *
 * Restoring a lesson clears `deleted_at`, so it simply stops matching this
 * query; there is no separate cancellation to get wrong.
 *
 * Failures are per-video and non-fatal: a video that cannot be deleted keeps
 * `bunny_purged_at` NULL and is retried on the next run, so a Bunny outage
 * costs a day rather than losing the reference.
 */
@Injectable()
export class BunnyRetentionService {
  private readonly logger = new Logger(BunnyRetentionService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly stream: BunnyStreamService,
    private readonly storage: BunnyStorageService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /** Daily at 03:15 — off-peak, and late enough that a same-day delete still gets its full window. */
  @Cron('15 3 * * *', { name: 'bunny-video-retention' })
  async purgeExpired(): Promise<{ scanned: number; deleted: number; failed: number }> {
    // A long run must never overlap the next tick and double-delete.
    if (this.running) {
      this.logger.warn('Previous retention run still in progress — skipping this tick.');
      return { scanned: 0, deleted: 0, failed: 0 };
    }
    if (!this.stream.configured) {
      this.logger.debug('Bunny Stream not configured — retention run skipped.');
      return { scanned: 0, deleted: 0, failed: 0 };
    }

    this.running = true;
    const totals = { scanned: 0, deleted: 0, failed: 0 };
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          const result = await this.purgeTenant(tenant.schemaName);
          totals.scanned += result.scanned;
          totals.deleted += result.deleted;
          totals.failed += result.failed;
          if (result.scanned) {
            this.logger.log(
              `[${tenant.subdomain}] retention: ${result.deleted} deleted, ${result.failed} failed ` +
                `of ${result.scanned} expired`,
            );
          }
        } catch (err) {
          // One broken tenant schema must not stop the rest.
          this.logger.error(
            `[${tenant.subdomain}] retention run failed: ${(err as Error).message}`,
          );
        }
      }
      if (totals.deleted || totals.failed) {
        this.logger.log(
          `Bunny retention complete: ${totals.deleted} deleted, ${totals.failed} failed, ${totals.scanned} scanned`,
        );
      }
      return totals;
    } finally {
      this.running = false;
    }
  }

  /** One tenant schema. Exposed for the admin-triggered dry run and tests. */
  async purgeTenant(
    schema: string,
    dryRun = false,
  ): Promise<{ scanned: number; deleted: number; failed: number; videos: ExpiredVideo[] }> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const settings = await m.query(
        `SELECT bunny_video_delete_after_days AS days FROM tenant_settings LIMIT 1`,
      );
      const days = Number(settings[0]?.days) || DEFAULT_RETENTION_DAYS;

      // Interval is parameterised via make_interval rather than string
      // concatenation, so the retention value can never reach SQL as text.
      const expired: ExpiredVideo[] = await m.query(
        `SELECT l.id AS lesson_id, v.video_provider_ref, l.deleted_at
           FROM lessons l
           JOIN lesson_video v ON v.lesson_id = l.id
          WHERE l.deleted_at IS NOT NULL
            AND l.deleted_at < now() - make_interval(days => $1)
            AND v.video_provider = 'bunny'
            AND v.bunny_purged_at IS NULL
            AND v.video_provider_ref <> ''`,
        [days],
      );

      const out = { scanned: expired.length, deleted: 0, failed: 0, videos: expired };
      if (dryRun) return out;

      for (const row of expired) {
        const videoId = this.stream.videoIdFromUrl(row.video_provider_ref);
        const ok = await this.stream.deleteVideo(videoId);
        if (ok) {
          // Marked only after Bunny confirms, so a failure is retried next run.
          await m.query(
            `UPDATE lesson_video SET bunny_purged_at = now() WHERE lesson_id = $1`,
            [row.lesson_id],
          );
          out.deleted++;
        } else {
          out.failed++;
        }
      }

      // LF35: then the Storage files of courses deleted longer than the retention days.
      const files = await this.purgeDeletedCourseFiles(m, days);
      out.deleted += files.deleted;
      out.failed += files.failed;
      return out;
    });
  }

  /**
   * LF35 (user 2026-11-09, 3a): a deleted course keeps its files for the retention days; then
   * its Storage files go (lesson PDF / audio / gallery / text images, uploads, cover). Database
   * rows stay (reports, history, certificates) until the workspace itself is purged.
   * Only our own saved keys are deleted (no folder listing); a key that a live course still
   * uses is never removed. `files_purged_at` is set only when every file is gone and every
   * video is purged, so a failure is retried on the next run.
   */
  private async purgeDeletedCourseFiles(m: EntityManager, days: number): Promise<{ deleted: number; failed: number }> {
    const out = { deleted: 0, failed: 0 };
    const due: Array<{ id: string }> = await m.query(
      `SELECT id FROM courses
        WHERE deleted_at IS NOT NULL AND files_purged_at IS NULL
          AND deleted_at < now() - make_interval(days => $1)`,
      [days],
    );
    if (!due.length) return out;
    // Only files in this workspace's own folder are ever deleted.
    const [{ id: tenantId }] = await m.query(`SELECT id FROM public.tenants WHERE schema_name = current_schema()`);
    const ownFolder = `t/${tenantId}/`;
    for (const { id } of due) {
      const keys = (await this.courseFileKeys(m, id)).filter((k) => k.startsWith(ownFolder));
      const inUse = await this.keysInUse(m, keys);
      let failed = 0;
      for (const key of keys) {
        if (inUse.has(key)) continue;
        if (await this.storage.removeChecked(key)) out.deleted++;
        else failed++;
      }
      const [{ n: videosLeft }] = await m.query(
        `SELECT COUNT(*)::int n FROM lesson_video v JOIN lessons l ON l.id = v.lesson_id
          WHERE l.course_id = $1 AND v.video_provider = 'bunny' AND v.video_provider_ref <> '' AND v.bunny_purged_at IS NULL`,
        [id],
      );
      out.failed += failed;
      if (failed || videosLeft) continue;
      await m.query(`UPDATE courses SET files_purged_at = now() WHERE id = $1`, [id]);
    }
    return out;
  }

  /** Every Storage key a course points to, from all its lessons (any state) and the course itself. */
  private async courseFileKeys(m: EntityManager, courseId: string): Promise<string[]> {
    const rows: Array<{ k: string | null }> = await m.query(
      `WITH cl AS (SELECT id FROM lessons WHERE course_id = $1)
       SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM lesson_audio WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT thumbnail_url FROM lesson_audio WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM lesson_gallery_images WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM lesson_text_images WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM file_uploads WHERE course_id = $1 OR lesson_id IN (SELECT id FROM cl)
       UNION SELECT cover_image_url FROM courses WHERE id = $1
       UNION SELECT thumbnail_url FROM courses WHERE id = $1`,
      [courseId],
    );
    return [...new Set(rows.map((r) => mediaKeyOf(r.k)).filter((k): k is string => !!k))];
  }

  /** Of these keys, the ones a course that is not deleted still uses. */
  private async keysInUse(m: EntityManager, keys: string[]): Promise<Set<string>> {
    if (!keys.length) return new Set();
    const rows: Array<{ k: string | null }> = await m.query(
      `WITH live AS (SELECT l.id FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.deleted_at IS NULL)
       SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT storage_key FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT thumbnail_url FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT storage_key FROM lesson_gallery_images WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT storage_key FROM lesson_text_images WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT f.storage_key FROM file_uploads f JOIN courses c ON c.id = f.course_id WHERE c.deleted_at IS NULL
       UNION SELECT storage_key FROM file_uploads WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT cover_image_url FROM courses WHERE deleted_at IS NULL
       UNION SELECT thumbnail_url FROM courses WHERE deleted_at IS NULL`,
    );
    const wanted = new Set(keys);
    return new Set(rows.map((r) => mediaKeyOf(r.k)).filter((k): k is string => !!k && wanted.has(k)));
  }
}
