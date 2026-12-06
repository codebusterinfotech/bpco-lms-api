// src/modules/courses/services/video-status.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { VideoSizeService } from './video-size.service';

export type VideoState = 'queued' | 'processing' | 'ready' | 'failed';

/** Videos checked per workspace per safety-job run, so one big backlog cannot hold up the rest. */
const BATCH = 50;
/** A video queued or processing longer than this raises one team alert (user choice 3a). */
const STUCK_AFTER_HOURS = 2;

/**
 * Bunny's WEBHOOK status numbers (bunny.net/docs/stream/webhooks). Not the same as the video
 * object's numbers: here 3 is Finished. 4 (one resolution done), 6 to 10 (upload and AI
 * events) do not change the saved status, so they are left out.
 */
export function stateFromWebhook(status: number): VideoState | null {
  switch (status) {
    case 0:
      return 'queued';
    case 1:
    case 2:
      return 'processing';
    case 3:
      return 'ready';
    case 5:
      return 'failed';
    default:
      return null;
  }
}

/**
 * Bunny's VIDEO OBJECT status numbers (GET video): 0 created and 1 uploaded wait in Bunny's
 * queue, 2 processing, 3 transcoding, 4 finished, 5 error, 6 upload failed, 7 and 8 playable.
 */
export function stateFromVideoObject(status: number): VideoState {
  if (status === 5 || status === 6) return 'failed';
  if (status >= 4) return 'ready';
  return status <= 1 ? 'queued' : 'processing';
}

export interface BunnyWebhookBody {
  VideoGuid?: unknown;
  Status?: unknown;
  Timestamp?: unknown;
  Reason?: unknown;
}

/**
 * LF71 (DEC-161): keeps lesson_video.processing_status equal to what Bunny really did with
 * the video. Three writers, one rule set (`apply`): the signed Bunny webhook, the open lesson
 * editor's encode-status check, and a safety job every 30 minutes for anything a webhook
 * missed (Bunny drops a webhook after about 4 hours of retries). Rules: only the lesson's
 * current video counts (events for a replaced video are ignored), an event older than the
 * newest one applied is ignored, and a ready video stays ready (only a new upload resets it).
 */
@Injectable()
export class VideoStatusService {
  private readonly logger = new Logger(VideoStatusService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly stream: BunnyStreamService,
    private readonly videoSize: VideoSizeService,
    private readonly alerts: TeamAlertService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /** A Bunny webhook whose signature was already checked. Unknown videos are ignored. */
  async handleWebhook(body: BunnyWebhookBody): Promise<'saved' | 'ignored'> {
    const guid = typeof body.VideoGuid === 'string' ? body.VideoGuid : '';
    const state = typeof body.Status === 'number' ? stateFromWebhook(body.Status) : null;
    if (!guid || !state) return 'ignored';
    const at = typeof body.Timestamp === 'string' && !Number.isNaN(Date.parse(body.Timestamp)) ? new Date(body.Timestamp) : null;
    const owner = await this.ownerOf(guid);
    if (!owner) {
      // Another project's video in a shared library, or one already deleted (DEV, LF71 notes).
      this.logger.log(`Bunny webhook for an unknown video ${guid} ignored`);
      return 'ignored';
    }
    const reason = typeof body.Reason === 'string' ? body.Reason : null;
    const saved = await this.apply(owner.schema, owner.lessonId, guid, state, { at, reason });
    return saved ? 'saved' : 'ignored';
  }

  /** The open editor asked Bunny (encode-status): save what it said. Never throws. */
  async saveFromCheck(lessonId: string, guid: string, s: { status: number; encodeProgress: number; length: number }): Promise<void> {
    try {
      const schema: string = (await this.tenantDb.runInTenant((m) => m.query(`SELECT current_schema() AS s`)))[0].s;
      await this.apply(schema, lessonId, guid, stateFromVideoObject(s.status), { progress: s.encodeProgress, length: s.length });
    } catch (err) {
      this.logger.warn(`Saving the encode status failed for lesson ${lessonId}: ${(err as Error)?.message ?? err}`);
    }
  }

  @Cron('*/30 * * * *', { name: 'video-status-check' })
  async checkPending(): Promise<void> {
    if (this.running || !this.stream.configured) return;
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          await this.checkPendingIn(tenant.schemaName, tenant.subdomain);
        } catch (err) {
          // One broken workspace must not stop the rest.
          this.logger.error(`[${tenant.subdomain}] video status check failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  /** One workspace: ask Bunny about videos still queued or processing; alert once when stuck. */
  async checkPendingIn(schema: string, subdomain: string): Promise<void> {
    const pending: Array<{ lesson_id: string; video_provider_ref: string; stuck: boolean; alerted: boolean }> =
      await this.tenantDb.runInSchema(schema, (m) =>
        m.query(
          `SELECT v.lesson_id, v.video_provider_ref,
                  (v.processing_since < now() - interval '${STUCK_AFTER_HOURS} hours') AS stuck,
                  (v.stuck_alert_sent_at IS NOT NULL) AS alerted
             FROM lesson_video v
            WHERE v.video_provider = 'bunny'
              AND v.processing_status IN ('queued', 'processing')
              AND v.bunny_purged_at IS NULL
            ORDER BY v.processing_since NULLS FIRST
            LIMIT ${BATCH}`,
        ),
      );
    for (const v of pending) {
      const guid = this.stream.videoIdFromUrl(v.video_provider_ref);
      let state: VideoState | null = null;
      try {
        const s = await this.stream.getStatus(guid);
        state = stateFromVideoObject(s.status);
        await this.apply(schema, v.lesson_id, guid, state, { progress: s.encodeProgress, length: s.length });
      } catch (err) {
        // A Bunny hiccup: this video is simply checked again on the next run.
        this.logger.warn(`[${subdomain}] video status for lesson ${v.lesson_id} not checked: ${(err as Error).message}`);
      }
      const stillPending = state === null || state === 'queued' || state === 'processing';
      if (stillPending && v.stuck && !v.alerted) {
        await this.alerts.send(
          'Video stuck in Bunny encoding',
          `Workspace ${subdomain}, lesson ${v.lesson_id}, Bunny video ${guid}: still queued or processing after ${STUCK_AFTER_HOURS} hours.`,
        );
        await this.tenantDb.runInSchema(schema, (m) =>
          m.query(`UPDATE lesson_video SET stuck_alert_sent_at = now() WHERE lesson_id = $1`, [v.lesson_id]),
        );
      }
    }
    await this.fillMissingLengths(schema);
  }

  /**
   * OP205: a video can turn ready before Bunny knows its length, and then nothing asks again until a
   * learner opens it, so the lesson list shows the rounded estimate. Ask Bunny once per such video;
   * once the length is saved it no longer matches. A failure is logged in afterReady and tried next run.
   */
  private async fillMissingLengths(schema: string): Promise<void> {
    const missing: Array<{ lesson_id: string; video_provider_ref: string }> = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `SELECT v.lesson_id, v.video_provider_ref
           FROM lesson_video v JOIN lessons l ON l.id = v.lesson_id
          WHERE v.video_provider = 'bunny'
            AND v.processing_status = 'ready'
            AND v.duration_seconds IS NULL
            AND v.bunny_purged_at IS NULL
            AND l.deleted_at IS NULL
          LIMIT ${BATCH}`,
      ),
    );
    for (const v of missing) await this.afterReady(schema, v.lesson_id, this.stream.videoIdFromUrl(v.video_provider_ref));
  }

  /** Workspace schema and lesson of a Bunny video, from the public lookup (null when unknown). */
  private async ownerOf(guid: string): Promise<{ schema: string; lessonId: string } | null> {
    const rows: Array<{ schema_name: string; lesson_id: string }> = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT schema_name, lesson_id FROM public.bunny_video_lessons WHERE bunny_video_id = $1`, [guid]),
    );
    return rows[0] ? { schema: rows[0].schema_name, lessonId: rows[0].lesson_id } : null;
  }

  /**
   * Saves a status for the lesson's CURRENT video. Returns false when nothing changed
   * (a replaced video, an older event, or a ready video told it is still processing).
   */
  private async apply(
    schema: string,
    lessonId: string,
    guid: string,
    state: VideoState,
    opts: { at?: Date | null; progress?: number; length?: number; reason?: string | null },
  ): Promise<boolean> {
    const result = await this.tenantDb.runInSchema(schema, async (m: EntityManager): Promise<'not_current' | 'skipped' | 'saved'> => {
      const [row]: Array<{ ref: string; status: string; event_at: Date | null; purged: boolean }> = await m.query(
        `SELECT video_provider_ref AS ref, processing_status AS status, status_event_at AS event_at,
                (bunny_purged_at IS NOT NULL) AS purged
           FROM lesson_video WHERE lesson_id = $1 FOR UPDATE`,
        [lessonId],
      );
      if (!row || this.stream.videoIdFromUrl(row.ref) !== guid) return 'not_current';
      if (row.purged) return 'not_current'; // deleted from Bunny (e.g. over the limit, LF72): never brought back
      if (opts.at && row.event_at && new Date(row.event_at) >= opts.at) return 'skipped';
      if (row.status === 'ready') return 'skipped'; // never back to queued or processing; ready again changes nothing
      const progress = state === 'ready' ? 100 : state === 'failed' ? 0 : Math.max(0, Math.min(100, Math.round(opts.progress ?? 0)));
      await m.query(
        `UPDATE lesson_video
            SET processing_status = $2,
                processing_progress_pct = $3,
                processing_error = $4,
                status_event_at = COALESCE($5, status_event_at),
                updated_at = now()
          WHERE lesson_id = $1`,
        [lessonId, state, progress, state === 'failed' ? (opts.reason || 'Bunny could not process this video.') : null, opts.at ?? null],
      );
      return 'saved';
    });
    if (result === 'not_current') return false;
    // Also for a video that was already ready: an older one may still miss its length or real size.
    if (state === 'ready') await this.afterReady(schema, lessonId, guid, opts.length);
    return result === 'saved';
  }

  /** Once ready: save the real length, size and Bunny total (SEC40, SEC62, OP72). A failure is logged, never thrown. */
  private async afterReady(schema: string, lessonId: string, guid: string, knownLength?: number): Promise<void> {
    try {
      const [v]: Array<{ duration_seconds: number | null; size_confirmed_at: Date | null; file_size_bytes: string; bunny_total_bytes: string | null }> =
        await this.tenantDb.runInSchema(schema, (m) =>
          m.query(`SELECT duration_seconds, size_confirmed_at, file_size_bytes, bunny_total_bytes FROM lesson_video WHERE lesson_id = $1`, [lessonId]),
        );
      if (!v) return;
      if (!v.duration_seconds) {
        const length = knownLength && knownLength > 0 ? knownLength : (await this.stream.getStatus(guid)).length;
        if (length > 0) {
          await this.tenantDb.runInSchema(schema, (m) =>
            m.query(`UPDATE lesson_video SET duration_seconds = $2 WHERE lesson_id = $1`, [lessonId, Math.round(length)]),
          );
        }
      }
      if (!v.size_confirmed_at) await this.videoSize.confirm(lessonId, guid, Number(v.file_size_bytes) || 0, schema);
      else if (v.bunny_total_bytes === null) await this.videoSize.fillTotal(lessonId, guid, schema);
    } catch (err) {
      this.logger.warn(`Saving the encoded video details failed for lesson ${lessonId}: ${(err as Error)?.message ?? err}`);
    }
  }
}
