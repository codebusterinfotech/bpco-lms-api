// src/modules/courses/services/bunny-cleanup.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { queueBunnyCleanup } from '../../../common/bunny-cleanup-queue';
import { ABANDONED_UPLOAD_HOURS, REPLACED_KEEP_DAYS } from '../../../common/content-retention';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
/** Queue rows handled per run. */
const BATCH = 50;
/** After this many failed deletes the row is `failed` and the team is alerted (LF77). */
const MAX_ATTEMPTS = 10;

/** Wait before the next try: 15 min, doubling, at most 12 hours (10 tries cover about 2 days). */
export function retryDelayMinutes(attempts: number): number {
  return Math.min(15 * 2 ** Math.max(0, attempts - 1), 12 * 60);
}

interface QueueRow {
  bunny_video_id: string;
  schema_name: string | null;
  reason: string;
  attempts: number;
}

/**
 * LF73: deletes the Bunny Stream videos in public.bunny_video_cleanup. Every run:
 *  1. sweep: in each workspace, upload tickets whose video is not the lesson's current
 *     one are queued once the wait is over (`replaced`: 7 days after the newer video, OP79
 *     was saved; `abandoned`: an upload never finished, 24 hours after its ticket);
 *  2. delete what is due. Safety first: a video that is a lesson's current video is
 *     never deleted (`kept`), except a lesson deleted past its retention days
 *     (`lesson_deleted`, queued by BunnyRetentionService). On success the row is `done`,
 *     its webhook lookup row goes, and a deleted lesson's video is marked purged.
 * Only IDs from our own tickets and lessons are ever queued, so another project's videos
 * in a shared library are never touched.
 */
@Injectable()
export class BunnyCleanupService {
  private readonly logger = new Logger(BunnyCleanupService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly stream: BunnyStreamService,
    private readonly alerts: TeamAlertService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  @Cron('*/15 * * * *', { name: 'bunny-video-cleanup' })
  async run(): Promise<void> {
    if (this.running || !this.stream.configured) return;
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const t of tenants) {
        if (!t.schemaName) continue;
        try {
          await this.sweepIn(t.schemaName);
        } catch (err) {
          // One broken workspace must not stop the rest.
          this.logger.error(`[${t.subdomain}] Bunny clean-up sweep failed: ${(err as Error).message}`);
        }
      }
      const r = await this.deleteDue();
      if (r.deleted || r.failed) this.logger.log(`Bunny clean-up: ${r.deleted} deleted, ${r.failed} failed, ${r.kept} kept`);
    } finally {
      this.running = false;
    }
  }

  /** One workspace: queue replaced and abandoned uploads whose wait is over. Returns how many. */
  async sweepIn(schema: string): Promise<number> {
    const rows: Array<{ id: string; lesson_id: string; abandoned: boolean }> = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `SELECT t.bunny_video_id AS id, t.lesson_id, (t.used_at IS NULL) AS abandoned
           FROM video_upload_tickets t
           LEFT JOIN lesson_video v ON v.lesson_id = t.lesson_id
          WHERE (v.video_provider_ref IS NULL OR v.video_provider_ref NOT LIKE '%' || t.bunny_video_id || '%')
            AND NOT EXISTS (SELECT 1 FROM public.bunny_video_cleanup c WHERE c.bunny_video_id = t.bunny_video_id AND c.state <> 'kept')
            AND (
              (t.used_at IS NULL AND t.issued_at < now() - make_interval(hours => $1))
              OR (t.used_at IS NOT NULL AND COALESCE(
                    (SELECT min(n.used_at) FROM video_upload_tickets n WHERE n.lesson_id = t.lesson_id AND n.used_at > t.used_at),
                    v.updated_at, t.used_at) < now() - make_interval(days => $2))
            )
          LIMIT 500`,
        [ABANDONED_UPLOAD_HOURS, REPLACED_KEEP_DAYS],
      ),
    );
    if (!rows.length) return 0;
    await this.tenantDb.runInSchema('public', (m) =>
      queueBunnyCleanup(
        m,
        rows.map((r) => ({ videoId: r.id, schema, lessonId: r.lesson_id, reason: r.abandoned ? 'abandoned' : 'replaced' })),
      ),
    );
    return rows.length;
  }

  /** Deletes the queued videos that are due. */
  async deleteDue(): Promise<{ deleted: number; failed: number; kept: number }> {
    const out = { deleted: 0, failed: 0, kept: 0 };
    const due: QueueRow[] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(
        `SELECT bunny_video_id, schema_name, reason, attempts FROM public.bunny_video_cleanup
          WHERE state = 'waiting' AND not_before <= now()
          ORDER BY not_before LIMIT ${BATCH}`,
      ),
    );
    for (const row of due) {
      try {
        const r = await this.handle(row);
        out[r]++;
      } catch (err) {
        // A database hiccup on one row: it stays waiting and is tried on the next run.
        this.logger.error(`Bunny clean-up of ${row.bunny_video_id} failed: ${(err as Error).message}`);
      }
    }
    return out;
  }

  private async handle(row: QueueRow): Promise<'deleted' | 'failed' | 'kept'> {
    const id = row.bunny_video_id;
    const schema = (await this.schemaExists(row.schema_name)) ? row.schema_name : null;
    if (schema && (await this.stillInUse(schema, id, row.reason))) {
      await this.setRow(id, `state = 'kept', done_at = now()`);
      return 'kept';
    }
    const res = await this.stream.deleteVideoResult(id);
    if (res.ok) {
      await this.tenantDb.runInSchema('public', async (m) => {
        await m.query(`UPDATE public.bunny_video_cleanup SET state = 'done', done_at = now(), last_error = NULL WHERE bunny_video_id = $1`, [id]);
        await m.query(`DELETE FROM public.bunny_video_lessons WHERE bunny_video_id = $1`, [id]);
      });
      if (schema) {
        // A deleted lesson's video: marked gone, so the course's file clean-up (LF35) can finish.
        await this.tenantDb.runInSchema(schema, (m) =>
          m.query(
            `UPDATE lesson_video SET bunny_purged_at = now()
              WHERE video_provider = 'bunny' AND bunny_purged_at IS NULL AND video_provider_ref LIKE '%' || $1 || '%'`,
            [id],
          ),
        );
      }
      return 'deleted';
    }
    const attempts = row.attempts + 1;
    const error = res.error ?? 'Bunny did not confirm the delete';
    if (attempts >= MAX_ATTEMPTS) {
      await this.tenantDb.runInSchema('public', (m) =>
        m.query(`UPDATE public.bunny_video_cleanup SET state = 'failed', attempts = $2, last_error = $3 WHERE bunny_video_id = $1`, [id, attempts, error]),
      );
      await this.alerts.send(
        'Bunny video could not be deleted',
        `Bunny video ${id} (${row.reason}, ${row.schema_name ?? 'no workspace'}) failed ${attempts} times; last error: ${error}. ` +
          `Delete it in the Bunny portal, then set its row in public.bunny_video_cleanup to done.`,
      );
    } else {
      await this.tenantDb.runInSchema('public', (m) =>
        m.query(
          `UPDATE public.bunny_video_cleanup
              SET attempts = $2, last_error = $3, not_before = now() + make_interval(mins => $4)
            WHERE bunny_video_id = $1`,
          [id, attempts, error, retryDelayMinutes(attempts)],
        ),
      );
    }
    return 'failed';
  }

  /**
   * True when a lesson still plays this video. A lesson deleted past its retention days
   * (reason lesson_deleted) does not count; a restored one does.
   */
  private async stillInUse(schema: string, id: string, reason: string): Promise<boolean> {
    const rows: Array<{ deleted: boolean }> = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `SELECT (l.deleted_at IS NOT NULL) AS deleted
           FROM lesson_video v JOIN lessons l ON l.id = v.lesson_id
          WHERE v.video_provider = 'bunny' AND v.bunny_purged_at IS NULL AND v.video_provider_ref LIKE '%' || $1 || '%'`,
        [id],
      ),
    );
    return rows.some((r) => !r.deleted || reason !== 'lesson_deleted');
  }

  private async schemaExists(schema: string | null): Promise<boolean> {
    if (!schema || !/^[a-z0-9_]+$/.test(schema)) return false;
    const rows = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [schema]),
    );
    return rows.length > 0;
  }

  private async setRow(id: string, set: string): Promise<void> {
    await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.bunny_video_cleanup SET ${set} WHERE bunny_video_id = $1`, [id]));
  }
}
