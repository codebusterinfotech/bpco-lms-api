// src/modules/courses/services/bunny-retention.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';

/** Used when BUNNY_VIDEO_DELETE_AFTER_DAYS is unset or unparseable. */
const DEFAULT_RETENTION_DAYS = 30;

/** Platform-wide retention window, in days. One value for every tenant. */
function retentionDays(): number {
  const raw = Number(process.env.BUNNY_VIDEO_DELETE_AFTER_DAYS);
  return Number.isFinite(raw) && raw >= 1 && raw <= 3650
    ? Math.floor(raw)
    : DEFAULT_RETENTION_DAYS;
}

interface ExpiredVideo {
  lesson_id: string;
  video_provider_ref: string;
  deleted_at: Date;
}

/**
 * Deletes Bunny Stream assets belonging to lessons that have been soft-deleted
 * for longer than BUNNY_VIDEO_DELETE_AFTER_DAYS (platform-wide).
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
      const days = retentionDays();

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
      return out;
    });
  }
}
