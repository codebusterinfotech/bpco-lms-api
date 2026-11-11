// src/modules/courses/services/video-size.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { formatBytes } from '../../../common/upload-limits';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { LessonContentService } from './lesson-content.service';

/** Videos checked per workspace per run, so one big backlog cannot hold up the rest. */
const BATCH = 50;

/**
 * The real size of a video, from what the browser declared and what Bunny reports, or
 * null while Bunny has not measured it yet (SEC62, DEC-79):
 *  - the original file's size, when Bunny has it: exactly what the admin uploaded;
 *  - otherwise, once encoding has finished (a library that keeps no originals): the
 *    declared size, but never more than everything Bunny stores for the video.
 */
export function realVideoSize(declared: number, bunny: { original: number; total: number; ready: boolean }): number | null {
  if (bunny.original > 0) return bunny.original;
  if (!bunny.ready) return null;
  return bunny.total > 0 ? Math.min(declared, bunny.total) : declared;
}

interface PendingVideo {
  lesson_id: string;
  video_provider_ref: string;
  file_size_bytes: string;
}

/**
 * Videos go straight from the browser to Bunny Stream, so the size the browser declares
 * is only an early check. This replaces it with the real size from Bunny: right away when
 * the lesson editor sees encoding finish, and by a regular job for the rest (an editor
 * closed early, videos uploaded before this check). Storage usage and the 90% email then
 * count real sizes. Nothing is deleted when the real size goes over the plan; further
 * uploads are refused until space is freed.
 */
@Injectable()
export class VideoSizeService {
  private readonly logger = new Logger(VideoSizeService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly stream: BunnyStreamService,
    private readonly content: LessonContentService,
    private readonly uploadLimits: UploadLimitsService,
    private readonly alerts: TeamAlertService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /** Confirms one lesson's video size now, if Bunny has measured it. True when confirmed. */
  async confirm(lessonId: string, videoId: string, declared: number, schema?: string): Promise<boolean> {
    const sizes = await this.stream.videoSizes(videoId);
    // LF72: the browser uploads straight to Bunny, so a crafted request can send a file
    // bigger than it declared. Only the original's measured size can show that (a library
    // that keeps no originals reports 0 here, and this check cannot run).
    const max = await this.uploadLimits.bytes('video');
    if (sizes.original > max) return this.removeOversized(lessonId, videoId, sizes.original, max, schema);
    const bytes = realVideoSize(declared, sizes);
    if (bytes === null) return false;
    await this.content.confirmVideoSize(lessonId, bytes, schema);
    return true;
  }

  /**
   * LF72 (user choice 1a): an original over the video limit is deleted from Bunny, the
   * lesson video is marked failed (publishing is blocked, LF71) and the team gets one alert.
   * Nothing changes until Bunny confirms the delete, so a failed delete is retried on the
   * next run. `bunny_purged_at` keeps later Bunny events from bringing the video back.
   */
  private async removeOversized(lessonId: string, videoId: string, actual: number, max: number, schema?: string): Promise<boolean> {
    if (!(await this.stream.deleteVideo(videoId))) {
      this.logger.warn(`Video ${videoId} (lesson ${lessonId}) is over the limit but Bunny did not delete it; retried on the next run`);
      return false;
    }
    const work = async (m: EntityManager) => {
      await m.query(
        `UPDATE lesson_video
            SET processing_status = 'failed', processing_progress_pct = 0, processing_error = $2,
                bunny_purged_at = now(), updated_at = now()
          WHERE lesson_id = $1`,
        [lessonId, `This video is over the ${formatBytes(max)} limit. Upload a smaller file.`],
      );
      return (await m.query(`SELECT current_schema() AS s`))[0].s as string;
    };
    const where = schema ? await this.tenantDb.runInSchema(schema, work) : await this.tenantDb.runInTenant(work);
    await this.content.confirmVideoSize(lessonId, 0, schema); // the file is gone: it no longer counts as storage
    await this.alerts.send(
      'Video over the upload limit removed',
      `Workspace schema ${where}, lesson ${lessonId}, Bunny video ${videoId}: ${formatBytes(actual)} uploaded, limit ${formatBytes(max)}. The upload went around the admin app's checks.`,
    );
    return true;
  }

  @Cron('*/20 * * * *', { name: 'video-size-confirm' })
  async confirmPending(): Promise<{ checked: number; confirmed: number }> {
    const totals = { checked: 0, confirmed: 0 };
    if (this.running || !this.stream.configured) return totals;
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          const r = await this.confirmPendingIn(tenant.schemaName);
          totals.checked += r.checked;
          totals.confirmed += r.confirmed;
        } catch (err) {
          // One broken workspace must not stop the rest.
          this.logger.error(`[${tenant.subdomain}] video size check failed: ${(err as Error).message}`);
        }
      }
      if (totals.confirmed) this.logger.log(`Video sizes confirmed from Bunny: ${totals.confirmed} of ${totals.checked}`);
      return totals;
    } finally {
      this.running = false;
    }
  }

  /** One workspace: Bunny Stream videos whose size is not confirmed yet. */
  async confirmPendingIn(schema: string): Promise<{ checked: number; confirmed: number }> {
    const pending: PendingVideo[] = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `SELECT v.lesson_id, v.video_provider_ref, v.file_size_bytes
           FROM lesson_video v
           JOIN lessons l ON l.id = v.lesson_id
          WHERE v.video_provider = 'bunny'
            AND v.size_confirmed_at IS NULL
            AND v.bunny_purged_at IS NULL
            AND v.video_provider_ref LIKE 'https://iframe.mediadelivery.net/%'
          ORDER BY l.created_at
          LIMIT ${BATCH}`,
      ),
    );
    let confirmed = 0;
    for (const v of pending) {
      try {
        const videoId = this.stream.videoIdFromUrl(v.video_provider_ref);
        if (await this.confirm(v.lesson_id, videoId, Number(v.file_size_bytes) || 0, schema)) confirmed++;
      } catch (err) {
        // A Bunny hiccup: this video is simply tried again on the next run.
        this.logger.warn(`video size for lesson ${v.lesson_id} not confirmed yet: ${(err as Error).message}`);
      }
    }
    return { checked: pending.length, confirmed };
  }
}
