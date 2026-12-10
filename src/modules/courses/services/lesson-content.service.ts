// src/modules/courses/lesson-content/lesson-content.service.ts
import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { TipTapSanitizerService } from '../../../common/services/tiptap-sanitizer.service';
import { assertDataUrlWithin } from '../../../common/upload-limits';
import { optimiseImageDataUrl } from '../../../common/image-optimise';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { mediaKeyOf, servedMediaUrl } from '../../../common/media-url';
import { REPLACED_KEEP_DAYS } from '../../../common/content-retention';
import { queueFileCleanup } from '../../../common/storage-file-cleanup-queue';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { Course } from '../../../entities/tenant/course.entity';
import { CourseModule } from '../../../entities/tenant/course-module.entity';
import { LessonText } from '../../../entities/tenant/lesson-text.entity';
import { LessonYoutube } from '../../../entities/tenant/lesson-youtube.entity';
import { DEFAULT_LINK_BUTTON_LABEL, LessonExternalLink } from '../../../entities/tenant/lesson-external-link.entity';
import { LessonVideo } from '../../../entities/tenant/lesson-video.entity';
import { LessonAudio } from '../../../entities/tenant/lesson-audio.entity';
import { LessonPdf } from '../../../entities/tenant/lesson-pdf.entity';
import { LessonImageGallery } from '../../../entities/tenant/lesson-image-gallery.entity';
import { LessonGalleryImage } from '../../../entities/tenant/lesson-gallery-image.entity';
import { LessonTextImage } from '../../../entities/tenant/lesson-text-image.entity';
import { textImageKey, withServedImages } from '../text-images';
import {
  PutExternalLinkDto,
  PutYoutubeDto,
  UpdateTextDto,
} from '../dto/lesson-content.dto';
import { recomputeCourseStorage, textBytes } from './course-storage';

// 5 MB (raised from scope §4's 50KB) — shared with the admin UI.
const DANGEROUS_SCHEMES = ['javascript:', 'data:', 'file:', 'vbscript:'];

@Injectable()
export class LessonContentService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly sanitizer: TipTapSanitizerService,
    private readonly uploadLimits: UploadLimitsService,
  ) {}

  // ---- text -----------------------------------------------------------------

  async getText(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'text', false);
      const row = await m.getRepository(LessonText).findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      // LF40: stored image addresses become links that work now (admin and learner).
      const images = await m.getRepository(LessonTextImage).find({ where: { lessonId } });
      const dto = textDto(row);
      return { ...dto, content_html: withServedImages(dto.content_html, images.map((i) => i.storageKey)) };
    });
  }

  /** LF40: the lesson's uploaded images and their total size. */
  private async textImages(m: EntityManager, lessonId: string) {
    const images = await m.getRepository(LessonTextImage).find({ where: { lessonId } });
    const byKey = new Map<string, string>();
    for (const i of images) {
      const k = textImageKey(i.storageKey);
      if (k) byKey.set(k, i.storageKey);
    }
    // OP79: a picture a save left out of the text no longer counts (removed from Bunny after 7 days).
    const bytes = images.filter((i) => !i.unusedSince).reduce((s, i) => s + Number(i.fileSizeBytes), 0);
    return { byKey, bytes };
  }

  /**
   * OP79: after a text save, a picture no longer in the saved text is marked unused (it stops
   * counting and is removed from Bunny after 7 days); one that is back in the text is in use
   * again. Pictures are matched by their storage key, whatever form the address takes.
   */
  private async markTextImageUse(m: EntityManager, lessonId: string, html: string): Promise<void> {
    const inText = new Set<string>();
    for (const [, src] of html.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/g)) {
      const k = textImageKey(src.replace(/&amp;/g, '&'));
      if (k) inText.add(k);
    }
    const repo = m.getRepository(LessonTextImage);
    for (const i of await repo.find({ where: { lessonId } })) {
      const used = inText.has(textImageKey(i.storageKey) ?? '');
      if (used && i.unusedSince) await repo.update({ id: i.id }, { unusedSince: null });
      if (!used && !i.unusedSince) await repo.update({ id: i.id }, { unusedSince: new Date() });
    }
  }

  /** OP79: a replaced Storage file goes from Bunny after 7 days (only if the address really changed). */
  private async queueReplaced(m: EntityManager, lessonId: string, oldStored: string | null, newStored: string): Promise<void> {
    if (!oldStored || mediaKeyOf(oldStored) === mediaKeyOf(newStored)) return;
    await queueFileCleanup(m, [{ stored: oldStored, lessonId, reason: 'replaced', afterDays: REPLACED_KEEP_DAYS }]);
  }

  /** LF40: record an image uploaded into a text lesson; it counts in storage at once. */
  async addTextImage(lessonId: string, file: { url: string; sizeBytes: number }) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'text', true);
      await m.getRepository(LessonTextImage).save(
        m.getRepository(LessonTextImage).create({ lessonId, storageKey: file.url, fileSizeBytes: String(file.sizeBytes) }),
      );
      const text = await m.getRepository(LessonText).findOne({ where: { lessonId } });
      const { bytes } = await this.textImages(m, lessonId);
      await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, textBytes(text?.contentHtml ?? '') + bytes);
      return { url: servedMediaUrl(file.url) ?? file.url };
    });
  }

  async updateText(lessonId: string, dto: UpdateTextDto) {
    const textMax = await this.uploadLimits.bytes('lessonTextHtml'); // LF83
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'text', true);
      const repo = m.getRepository(LessonText);

      const patch: Partial<LessonText> = {};
      // LF40: keep only this lesson's own uploaded images, stored as their stable address.
      const images = await this.textImages(m, lessonId);
      if (dto.content_html !== undefined)
        patch.contentHtml = this.sanitizer.sanitize(
          dto.content_html,
          textMax,
          'content_too_large',
          (src) => {
            const k = textImageKey(src);
            return k ? images.byKey.get(k) ?? null : null;
          },
        );

      if (Object.keys(patch).length > 0) {
        const existing = await repo.findOne({ where: { lessonId } });
        if (existing) {
          await repo.update({ lessonId }, patch);
        } else {
          // lesson_text is auto-created with the lesson; defend against absence.
          await repo.save(
            repo.create({
              lessonId,
              contentHtml: patch.contentHtml ?? '',
            }),
          );
        }
        // LF22: text we store counts towards the workspace's storage.
        if (patch.contentHtml !== undefined) {
          await this.markTextImageUse(m, lessonId, patch.contentHtml); // OP79
          const { bytes } = await this.textImages(m, lessonId);
          await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, textBytes(patch.contentHtml) + bytes);
        }
        await this.audit.logWith(m, {
          action: 'lesson.updated',
          category: 'lesson',
          entityType: 'lesson',
          entityId: lessonId,
          details: { content_type: 'text' },
        });
      }
      const row = await repo.findOne({ where: { lessonId } });
      const saved = textDto(row!);
      return { ...saved, content_html: withServedImages(saved.content_html, [...images.byKey.values()]) }; // LF40
    });
  }

  // ---- youtube --------------------------------------------------------------

  async getYoutube(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'youtube', false);
      const row = await m.getRepository(LessonYoutube).findOne({ where: { lessonId } });
      return row ? youtubeDto(row) : null;
    });
  }

  async putYoutube(lessonId: string, dto: PutYoutubeDto) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'youtube', true);
      const videoId = extractYoutubeId(dto.youtube_url);
      if (!videoId)
        throw new UnprocessableEntityException({
          error: { code: 'invalid_youtube_url', message: 'Could not parse a YouTube URL.' },
        });
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId))
        throw new UnprocessableEntityException({
          error: { code: 'invalid_youtube_video_id', message: 'Invalid YouTube video id.' },
        });

      const repo = m.getRepository(LessonYoutube);
      const existing = await repo.findOne({ where: { lessonId } });
      const fields = {
        youtubeVideoId: videoId,
        youtubeUrl: dto.youtube_url,
        // OP165: no value sent keeps the saved one; a new lesson starts on the standard 90%.
        minWatchPercent: dto.min_watch_percent ?? existing?.minWatchPercent ?? 90,
        // OP182: the length the editor read; with none sent, the same video keeps its length and
        // another video has none until the editor reads it.
        ...(dto.duration_seconds != null
          ? { cachedDurationSec: Math.round(dto.duration_seconds), metadataFetchedAt: new Date() }
          : existing && existing.youtubeVideoId !== videoId
            ? { cachedDurationSec: null, metadataFetchedAt: null }
            : {}),
      };
      if (existing) await repo.update({ lessonId }, fields);
      else await repo.save(repo.create({ lessonId, ...fields }));

      await this.audit.logWith(m, {
        action: 'lesson.content_uploaded',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        details: { content_type: 'youtube', youtube_video_id: videoId },
      });
      const row = await repo.findOne({ where: { lessonId } });
      return youtubeDto(row!);
    });
  }

  // ---- external link --------------------------------------------------------

  async getExternalLink(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'external_link', false);
      const row = await m
        .getRepository(LessonExternalLink)
        .findOne({ where: { lessonId } });
      return row ? externalLinkDto(row) : null;
    });
  }

  async putExternalLink(lessonId: string, dto: PutExternalLinkDto) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'external_link', true);
      this.assertSafeUrl(dto.external_url);

      const repo = m.getRepository(LessonExternalLink);
      const fields = {
        externalUrl: dto.external_url,
        buttonLabel: dto.button_label?.trim() || DEFAULT_LINK_BUTTON_LABEL, // OP184: blank = the default
        shortDescription: dto.short_description ?? null,
      };
      const existing = await repo.findOne({ where: { lessonId } });
      if (existing) await repo.update({ lessonId }, fields);
      else await repo.save(repo.create({ lessonId, ...fields }));

      await this.audit.logWith(m, {
        action: 'lesson.content_uploaded',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        details: { content_type: 'external_link' },
      });
      const row = await repo.findOne({ where: { lessonId } });
      return externalLinkDto(row!);
    });
  }

  // ---- video ----------------------------------------------------------------

  async getVideo(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'video', false);
      const row = await m.getRepository(LessonVideo).findOne({ where: { lessonId } });
      return row ? videoDto(row) : null;
    });
  }

  /**
   * Persist an uploaded video. The controller has already written the file to
   * local disk (dev media pipeline) and passes the public URL + size here.
   */
  /** Guard used before creating a remote (Bunny Stream) video for a lesson. */
  async assertVideoUploadable(lessonId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'video', true);
    });
  }

  /** Records the Bunny video an upload ticket created for this lesson; finalize accepts only that one (SEC43). */
  async recordVideoTicket(lessonId: string, videoId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      await m.query(`INSERT INTO video_upload_tickets (bunny_video_id, lesson_id) VALUES ($1, $2)`, [videoId, lessonId]);
      // LF71: the Bunny webhook finds the workspace and lesson of a video here
      // (current_schema() is this workspace's schema inside runInTenant).
      await m.query(
        `INSERT INTO public.bunny_video_lessons (bunny_video_id, schema_name, lesson_id) VALUES ($1, current_schema(), $2)
           ON CONFLICT (bunny_video_id) DO NOTHING`,
        [videoId, lessonId],
      );
    });
  }

  /**
   * One Bunny library holds every workspace's videos, so a video ID from the browser is
   * saved only when this workspace issued it for this lesson (SEC43). Otherwise another
   * workspace's video could be played here, or purged with this lesson. Sending the same
   * video again (a retried request) is fine.
   */
  private async useVideoTicket(m: EntityManager, lessonId: string, videoId: unknown): Promise<void> {
    const [ticket] =
      typeof videoId === 'string'
        ? await m.query(`SELECT 1 FROM video_upload_tickets WHERE bunny_video_id = $1 AND lesson_id = $2`, [videoId, lessonId])
        : [];
    if (!ticket) {
      throw new UnprocessableEntityException({
        error: { code: 'video_not_for_lesson', message: 'This video was not uploaded to this lesson. Please upload it again.' },
      });
    }
    await m.query(`UPDATE video_upload_tickets SET used_at = COALESCE(used_at, now()) WHERE bunny_video_id = $1`, [videoId]);
  }

  /** The real length, from Bunny: what the learner's watched time is checked against (SEC40). */
  async setVideoLength(lessonId: string, seconds: number): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      await m.getRepository(LessonVideo).update({ lessonId }, { durationSeconds: Math.round(seconds) });
    });
  }

  async setVideo(
    lessonId: string,
    file: { url: string; sizeBytes: number; provider?: string; stream?: { videoId: unknown } },
  ) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'video', true);
      // A browser-uploaded Bunny Stream video: its ID came from the browser, so check it.
      if (file.stream) await this.useVideoTicket(m, lessonId, file.stream.videoId);
      const repo = m.getRepository(LessonVideo);
      const fields = {
        videoProvider: file.provider ?? 'local',
        videoProviderRef: file.url,
        durationSeconds: null, // a replaced video has its own length; filled from Bunny when known
        fileSizeBytes: String(file.sizeBytes),
        // LF71: a Bunny Stream video still has to be encoded; Bunny's webhook, the safety
        // job or the open editor saves the real status. A file sent through the API is ready.
        processingStatus: file.stream ? 'processing' : 'ready',
        processingProgressPct: file.stream ? 0 : 100,
        processingError: null,
        processingSince: file.stream ? new Date() : null,
        statusEventAt: null,
        stuckAlertSentAt: null,
        // A browser upload straight to Bunny only declares its size; it is confirmed from
        // Bunny later (SEC62, DEC-79). A file that came through the API was measured here.
        sizeConfirmedAt: file.stream ? null : new Date(),
        bunnyTotalBytes: null, // OP72: filled from Bunny once this video is encoded
      };
      const existing = await repo.findOne({ where: { lessonId } });
      // OP79: an old video file in Storage goes after 7 days (a Bunny Stream video is not a
      // Storage file; its replace is handled by the video clean-up, LF73).
      if (existing) await this.queueReplaced(m, lessonId, existing.videoProviderRef, file.url);
      if (existing) await repo.update({ lessonId }, fields);
      else await repo.save(repo.create({ lessonId, ...fields }));
      await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, file.sizeBytes);

      await this.audit.logWith(m, {
        action: 'lesson.content_uploaded',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        details: { content_type: 'video', size_bytes: file.sizeBytes },
      });
      const row = await repo.findOne({ where: { lessonId } });
      return videoDto(row!);
    });
  }

  /**
   * Replaces a video's declared size with its real size from Bunny and rolls it up into
   * the module and course storage (SEC62, DEC-79). `schema` is for the background job,
   * which runs outside a request.
   */
  async confirmVideoSize(lessonId: string, bytes: number, schema?: string): Promise<void> {
    const work = async (m: EntityManager) => {
      const [row]: Array<{ module_id: string; course_id: string }> = await m.query(
        `SELECT l.module_id, md.course_id FROM lessons l JOIN modules md ON md.id = l.module_id WHERE l.id = $1`,
        [lessonId],
      );
      if (!row) return;
      await m.getRepository(LessonVideo).update({ lessonId }, { fileSizeBytes: String(Math.round(bytes)), sizeConfirmedAt: new Date() });
      await this.recomputeStorage(m, lessonId, row.module_id, row.course_id, bytes);
    };
    if (schema) await this.tenantDb.runInSchema(schema, work);
    else await this.tenantDb.runInTenant(work);
  }

  async updateVideo(lessonId: string, minWatchPercent: number) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'video', true);
      const repo = m.getRepository(LessonVideo);
      const row = await repo.findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      const pct = Math.max(1, Math.min(100, Math.round(minWatchPercent)));
      await repo.update({ lessonId }, { minWatchPercent: pct });
      await this.logLesson(m, lessonId, 'lesson.settings_updated', {
        before: { min_watch_percent: row.minWatchPercent },
        after: { min_watch_percent: pct },
      });
      return videoDto((await repo.findOne({ where: { lessonId } }))!);
    });
  }

  // ---- audio ----------------------------------------------------------------

  async getAudio(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'audio', false);
      const row = await m.getRepository(LessonAudio).findOne({ where: { lessonId } });
      return row ? audioDto(row) : null;
    });
  }

  async setAudio(
    lessonId: string,
    file: { url: string; fileName: string; sizeBytes: number; format: string; durationSeconds: number | null },
  ) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'audio', true);
      const repo = m.getRepository(LessonAudio);
      const fields = {
        storageKey: file.url,
        fileName: file.fileName,
        fileSizeBytes: String(file.sizeBytes),
        fileFormat: file.format,
        durationSeconds: file.durationSeconds,
      };
      const existing = await repo.findOne({ where: { lessonId } });
      if (existing) await this.queueReplaced(m, lessonId, existing.storageKey, file.url); // OP79
      if (existing) await repo.update({ lessonId }, fields);
      else await repo.save(repo.create({ lessonId, ...fields }));
      await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, file.sizeBytes);

      await this.audit.logWith(m, {
        action: 'lesson.content_uploaded',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        details: { content_type: 'audio', size_bytes: file.sizeBytes },
      });
      const row = await repo.findOne({ where: { lessonId } });
      return audioDto(row!);
    });
  }

  async updateAudio(
    lessonId: string,
    dto: { minListenPercent?: number; thumbnailUrl?: string | null },
  ) {
    const posterMax = await this.uploadLimits.bytes('lessonThumbnail'); // LF83
    // Poster image rides in the JSON body as a data URL, so multer never sees
    // it — cap it here the same way the gallery/PDF uploads are capped. LF67: then
    // saved as an optimised WebP, before the transaction so it is not held open meanwhile.
    assertDataUrlWithin(dto.thumbnailUrl, posterMax, 'The thumbnail');
    const poster = await optimiseImageDataUrl(dto.thumbnailUrl, 'squareThumb');
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'audio', true);
      const repo = m.getRepository(LessonAudio);
      const row = await repo.findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      const patch: Partial<LessonAudio> = {};
      if (dto.minListenPercent !== undefined)
        patch.minListenPercent = Math.max(1, Math.min(100, Math.round(dto.minListenPercent)));
      if (dto.thumbnailUrl !== undefined) patch.thumbnailUrl = poster ?? null; // checked and optimised above (LF67)
      if (Object.keys(patch).length) await repo.update({ lessonId }, patch);
      const now = (await repo.findOne({ where: { lessonId } }))!;
      await this.logLesson(m, lessonId, 'lesson.settings_updated', {
        before: { min_listen_percent: row.minListenPercent, thumbnail: row.thumbnailUrl ? 'set' : 'none' },
        after: { min_listen_percent: now.minListenPercent, thumbnail: now.thumbnailUrl ? (now.thumbnailUrl === row.thumbnailUrl ? 'set' : 'replaced') : 'none' },
      });
      return audioDto(now);
    });
  }

  // ---- pdf ------------------------------------------------------------------

  async getPdf(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'pdf', false);
      const row = await m.getRepository(LessonPdf).findOne({ where: { lessonId } });
      return row ? pdfDto(row) : null;
    });
  }

  async setPdf(
    lessonId: string,
    file: { url: string; fileName: string; sizeBytes: number; pageCount: number | null },
  ) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'pdf', true);
      const repo = m.getRepository(LessonPdf);
      const fields = {
        storageKey: file.url,
        fileName: file.fileName,
        fileSizeBytes: String(file.sizeBytes),
        pageCount: file.pageCount,
      };
      const existing = await repo.findOne({ where: { lessonId } });
      if (existing) await this.queueReplaced(m, lessonId, existing.storageKey, file.url); // OP79
      // OP215: a minimum the new file can't reach becomes "every page", the rule updatePdf uses.
      const ruleNoLongerFits =
        existing?.minPagesRead != null && file.pageCount != null && existing.minPagesRead >= file.pageCount;
      if (existing) await repo.update({ lessonId }, ruleNoLongerFits ? { ...fields, minPagesRead: null } : fields);
      else await repo.save(repo.create({ lessonId, ...fields }));
      if (ruleNoLongerFits) {
        await this.logLesson(m, lessonId, 'lesson.settings_updated', {
          before: { min_pages_read: existing!.minPagesRead },
          after: { min_pages_read: null },
        });
      }
      await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, file.sizeBytes);

      await this.audit.logWith(m, {
        action: 'lesson.content_uploaded',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        details: { content_type: 'pdf', size_bytes: file.sizeBytes },
      });
      const row = await repo.findOne({ where: { lessonId } });
      return pdfDto(row!);
    });
  }

  async updatePdf(
    lessonId: string,
    autoCompleteOnLastPage: boolean,
    minPagesRead?: number | null,
  ) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'pdf', true);
      const repo = m.getRepository(LessonPdf);
      const row = await repo.findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      const patch: Partial<LessonPdf> = { autoCompleteOnLastPage };
      // Omitted (undefined) leaves the value untouched. null, or the last page, saves "all"
      // (OP165): the rule then follows the file, so a longer PDF uploaded later needs its new last page.
      if (minPagesRead !== undefined) {
        const pages = row.pageCount ?? null;
        patch.minPagesRead =
          minPagesRead === null || (pages != null && minPagesRead >= pages) ? null : Math.max(1, minPagesRead);
      }
      await repo.update({ lessonId }, patch);
      const now = (await repo.findOne({ where: { lessonId } }))!;
      await this.logLesson(m, lessonId, 'lesson.settings_updated', {
        before: { auto_complete_on_last_page: row.autoCompleteOnLastPage, min_pages_read: row.minPagesRead },
        after: { auto_complete_on_last_page: now.autoCompleteOnLastPage, min_pages_read: now.minPagesRead },
      });
      return pdfDto(now);
    });
  }

  // ---- image gallery --------------------------------------------------------

  private readonly MAX_GALLERY_IMAGES = 50;

  async getGallery(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'image_gallery', false);
      return this.galleryDto(m, lessonId);
    });
  }

  async addGalleryImages(
    lessonId: string,
    files: Array<{ url: string; fileName: string; sizeBytes: number }>,
  ) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'image_gallery', true);
      const containerRepo = m.getRepository(LessonImageGallery);
      const imageRepo = m.getRepository(LessonGalleryImage);

      // The gallery container row must exist before images can FK to it.
      if (!(await containerRepo.findOne({ where: { lessonId } })))
        await containerRepo.save(containerRepo.create({ lessonId, imageCount: 0 }));

      const current = await imageRepo.count({ where: { lessonId } });
      if (current + files.length > this.MAX_GALLERY_IMAGES)
        throw new UnprocessableEntityException({
          error: {
            code: 'gallery_limit',
            message: `A gallery can hold at most ${this.MAX_GALLERY_IMAGES} images.`,
          },
        });

      let order = current;
      for (const f of files) {
        await imageRepo.save(
          imageRepo.create({
            lessonId,
            storageKey: f.url,
            fileName: f.fileName,
            fileSizeBytes: String(f.sizeBytes),
            sortOrder: order++,
          }),
        );
      }
      await this.syncGalleryCount(m, lessonId);
      await this.recomputeGalleryStorage(m, lessonId, lesson.moduleId, lesson.courseId);
      await this.audit.logWith(m, {
        action: 'lesson.content_uploaded',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        details: { content_type: 'image_gallery', added: files.length },
      });
      return this.galleryDto(m, lessonId);
    });
  }

  async removeGalleryImage(lessonId: string, imageId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfType(m, lessonId, 'image_gallery', true);
      const imageRepo = m.getRepository(LessonGalleryImage);
      const img = await imageRepo.findOne({ where: { id: imageId, lessonId } });
      if (!img) throw this.contentNotFound();
      await imageRepo.delete({ id: imageId, lessonId });
      // OP79: the file goes from Bunny after 7 days; it stops counting at once (below).
      await queueFileCleanup(m, [{ stored: img.storageKey, lessonId, reason: 'removed', afterDays: REPLACED_KEEP_DAYS }]);
      // Compact sort_order so it stays 0..n-1.
      const rest = await imageRepo.find({ where: { lessonId }, order: { sortOrder: 'ASC' } });
      let order = 0;
      for (const r of rest) await imageRepo.update({ id: r.id }, { sortOrder: order++ });
      await this.syncGalleryCount(m, lessonId);
      await this.recomputeGalleryStorage(m, lessonId, lesson.moduleId, lesson.courseId);
      await this.logLesson(m, lessonId, 'lesson.gallery_image_removed');
      return this.galleryDto(m, lessonId);
    });
  }

  async updateGalleryImage(lessonId: string, imageId: string, caption: string | null) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'image_gallery', true);
      const imageRepo = m.getRepository(LessonGalleryImage);
      const img = await imageRepo.findOne({ where: { id: imageId, lessonId } });
      if (!img) throw this.contentNotFound();
      const clean = caption?.trim() ? caption.trim().slice(0, 500) : null;
      await imageRepo.update({ id: imageId, lessonId }, { caption: clean });
      await this.logLesson(m, lessonId, 'lesson.gallery_caption_changed', { before: { caption: img.caption }, after: { caption: clean } });
      return this.galleryDto(m, lessonId);
    });
  }

  async reorderGallery(lessonId: string, orderedIds: string[]) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'image_gallery', true);
      const imageRepo = m.getRepository(LessonGalleryImage);
      const existing = new Set(
        (await imageRepo.find({ where: { lessonId }, select: { id: true } })).map((r) => r.id),
      );
      let order = 0;
      for (const id of orderedIds) {
        if (existing.has(id)) await imageRepo.update({ id, lessonId }, { sortOrder: order++ });
      }
      if (order) await this.logLesson(m, lessonId, 'lesson.gallery_reordered');
      return this.galleryDto(m, lessonId);
    });
  }

  /** Set the minimum-images-viewed completion rule; null clears it (no minimum). */
  async setGalleryMinImages(lessonId: string, minImagesViewed?: number | null) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'image_gallery', true);
      const repo = m.getRepository(LessonImageGallery);
      const row = await repo.findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      // Omitted (undefined) leaves the value untouched. null, or every image, saves "all" (OP165):
      // the rule then follows the gallery, so images added later are needed too.
      if (minImagesViewed !== undefined) {
        const count = await m.getRepository(LessonGalleryImage).count({ where: { lessonId } });
        const val =
          minImagesViewed === null || (count > 0 && minImagesViewed >= count) ? null : Math.max(1, minImagesViewed);
        await repo.update({ lessonId }, { minImagesViewed: val });
        await this.logLesson(m, lessonId, 'lesson.settings_updated', {
          before: { min_images_viewed: row.minImagesViewed },
          after: { min_images_viewed: val },
        });
      }
      return this.galleryDto(m, lessonId);
    });
  }

  /** OP71: a lesson change on the "Changes" tab; settings rows only when something changed. */
  private async logLesson(
    m: EntityManager,
    lessonId: string,
    action: string,
    change?: { before: Record<string, unknown>; after: Record<string, unknown> },
  ): Promise<void> {
    let diff: { before: Record<string, unknown>; after: Record<string, unknown> } | undefined;
    if (change) {
      const { before, after } = change;
      const keys = Object.keys(after).filter((k) => String(before[k] ?? '') !== String(after[k] ?? ''));
      if (!keys.length) return;
      diff = {
        before: Object.fromEntries(keys.map((k) => [k, before[k] ?? null])),
        after: Object.fromEntries(keys.map((k) => [k, after[k] ?? null])),
      };
    }
    await this.audit.logWith(m, { action, category: 'lesson', entityType: 'lesson', entityId: lessonId, ...(diff ?? {}) });
  }

  private async syncGalleryCount(m: EntityManager, lessonId: string): Promise<void> {
    const count = await m.getRepository(LessonGalleryImage).count({ where: { lessonId } });
    await m.getRepository(LessonImageGallery).update({ lessonId }, { imageCount: count });
  }

  /** Roll storage up the canonical chain: lesson → module → course. Keeps the
   *  builder's "N MB used" meter consistent with the lesson/module delete path
   *  (lessons.service.recomputeCounts also sums modules into the course). */
  private async recomputeStorage(
    m: EntityManager,
    lessonId: string,
    moduleId: string,
    courseId: string,
    lessonBytes: number,
  ): Promise<void> {
    await m
      .getRepository(Lesson)
      .update({ id: lessonId }, { storageBytes: String(Math.max(0, Math.round(lessonBytes))) });
    const modSum = await m
      .getRepository(Lesson)
      .createQueryBuilder('l')
      .select('COALESCE(SUM(l.storage_bytes), 0)', 'sum')
      .where('l.module_id = :mid', { mid: moduleId })
      .getRawOne<{ sum: string }>();
    await m
      .getRepository(CourseModule)
      .update({ id: moduleId }, { storageBytes: String(modSum?.sum ?? '0') });
    await recomputeCourseStorage(m, courseId); // LF22: modules + the course's own bytes
  }

  /** Gallery storage = sum of its image sizes. */
  private async recomputeGalleryStorage(
    m: EntityManager,
    lessonId: string,
    moduleId: string,
    courseId: string,
  ): Promise<void> {
    const raw = await m
      .getRepository(LessonGalleryImage)
      .createQueryBuilder('g')
      .select('COALESCE(SUM(g.file_size_bytes), 0)', 'sum')
      .where('g.lesson_id = :l', { l: lessonId })
      .getRawOne<{ sum: string }>();
    await this.recomputeStorage(m, lessonId, moduleId, courseId, Number(raw?.sum ?? 0));
  }

  private async galleryDto(m: EntityManager, lessonId: string) {
    const container = await m
      .getRepository(LessonImageGallery)
      .findOne({ where: { lessonId } });
    const images = await m
      .getRepository(LessonGalleryImage)
      .find({ where: { lessonId }, order: { sortOrder: 'ASC' } });
    return {
      lesson_id: lessonId,
      image_count: images.length,
      max_images: this.MAX_GALLERY_IMAGES,
      min_images_viewed: container?.minImagesViewed ?? null,
      images: images.map((r) => ({
        id: r.id,
        image_url: serveUrl(r.storageKey),
        file_name: r.fileName,
        file_size_bytes: Number(r.fileSizeBytes),
        caption: r.caption,
        sort_order: r.sortOrder,
        width: r.width,
        height: r.height,
      })),
    };
  }

  // ---- helpers --------------------------------------------------------------

  private assertSafeUrl(url: string): void {
    const lower = url.trim().toLowerCase();
    if (DANGEROUS_SCHEMES.some((s) => lower.startsWith(s)))
      throw new UnprocessableEntityException({
        error: { code: 'dangerous_url', message: 'This URL scheme is not allowed.' },
      });
    if (!/^https?:\/\//i.test(url.trim()))
      throw new UnprocessableEntityException({
        error: { code: 'invalid_url', message: 'URL must be HTTP or HTTPS.' },
      });
  }

  /** Resolves the lesson, asserts its content_type, and (for writes) mutability. */
  private async lessonOfType(
    m: EntityManager,
    lessonId: string,
    type: string,
    forWrite: boolean,
  ): Promise<Lesson> {
    const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId } });
    if (!lesson)
      throw new NotFoundException({
        error: { code: 'lesson_not_found', message: 'Lesson not found.' },
      });
    if (lesson.contentType !== type)
      throw new ConflictException({
        error: {
          code: 'lesson_content_type_mismatch',
          message: `Lesson is of type '${lesson.contentType}', not '${type}'.`,
        },
      });
    if (forWrite) {
      const course = await m
        .getRepository(Course)
        .findOne({ where: { id: lesson.courseId }, select: { id: true, status: true } });
      if (course?.status === 'archived')
        throw new GoneException({
          error: { code: 'course_archived', message: 'Archived courses are read-only.' },
        });
    }
    return lesson;
  }

  private contentNotFound() {
    return new NotFoundException({
      error: { code: 'content_not_set', message: 'No content has been set for this lesson.' },
    });
  }
}

function extractYoutubeId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const parts = u.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'v'].includes(parts[0])) return parts[1] ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Serve-URL for stored media (SEC61): a signed CDN link, or the checked /media/ route
 * without the CDN. Legacy …b-cdn.net/<key> rows are handled the same way; /uploads
 * and data: URLs pass through.
 */
function serveUrl(stored: string | null): string | null {
  return servedMediaUrl(stored);
}

function pdfDto(r: LessonPdf) {
  return {
    lesson_id: r.lessonId,
    pdf_url: serveUrl(r.storageKey),
    file_name: r.fileName,
    file_size_bytes: Number(r.fileSizeBytes),
    page_count: r.pageCount,
    auto_complete_on_last_page: r.autoCompleteOnLastPage,
    min_pages_read: r.minPagesRead,
  };
}

function audioDto(r: LessonAudio) {
  return {
    lesson_id: r.lessonId,
    audio_url: serveUrl(r.storageKey),
    file_name: r.fileName,
    file_size_bytes: Number(r.fileSizeBytes),
    file_format: r.fileFormat,
    duration_seconds: r.durationSeconds,
    min_listen_percent: r.minListenPercent,
    thumbnail_url: r.thumbnailUrl,
  };
}

function videoDto(r: LessonVideo) {
  return {
    lesson_id: r.lessonId,
    video_provider: r.videoProvider,
    video_url: r.videoProviderRef,
    file_size_bytes: Number(r.fileSizeBytes),
    duration_seconds: r.durationSeconds,
    processing_status: r.processingStatus,
    min_watch_percent: r.minWatchPercent,
    /** False while the size is still the one the browser declared (SEC62). */
    size_confirmed: r.sizeConfirmedAt != null,
  };
}

function textDto(r: LessonText) {
  return {
    lesson_id: r.lessonId,
    content_html: r.contentHtml,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt).toISOString(),
  };
}

function youtubeDto(r: LessonYoutube) {
  return {
    lesson_id: r.lessonId,
    youtube_video_id: r.youtubeVideoId,
    youtube_url: r.youtubeUrl,
    cached_title: r.cachedTitle,
    cached_thumbnail: r.cachedThumbnail,
    cached_duration_sec: r.cachedDurationSec,
    metadata_fetched_at: r.metadataFetchedAt
      ? new Date(r.metadataFetchedAt).toISOString()
      : null,
    min_watch_percent: r.minWatchPercent,
    embed_url: `https://www.youtube.com/embed/${r.youtubeVideoId}`,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt).toISOString(),
  };
}

function externalLinkDto(r: LessonExternalLink) {
  return {
    lesson_id: r.lessonId,
    external_url: r.externalUrl,
    button_label: r.buttonLabel,
    short_description: r.shortDescription,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt).toISOString(),
  };
}
