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
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { Course } from '../../../entities/tenant/course.entity';
import { LessonText } from '../../../entities/tenant/lesson-text.entity';
import { LessonYoutube } from '../../../entities/tenant/lesson-youtube.entity';
import { LessonExternalLink } from '../../../entities/tenant/lesson-external-link.entity';
import {
  PutExternalLinkDto,
  PutYoutubeDto,
  UpdateTextDto,
} from '../dto/lesson-content.dto';

const LESSON_TEXT_MAX_BYTES = 51200; // scope §4 (50KB)
const DANGEROUS_SCHEMES = ['javascript:', 'data:', 'file:', 'vbscript:'];

@Injectable()
export class LessonContentService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly sanitizer: TipTapSanitizerService,
  ) {}

  // ---- text -----------------------------------------------------------------

  async getText(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'text', false);
      const row = await m.getRepository(LessonText).findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      return textDto(row);
    });
  }

  async updateText(lessonId: string, dto: UpdateTextDto) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'text', true);
      const repo = m.getRepository(LessonText);

      const patch: Partial<LessonText> = {};
      if (dto.content_html !== undefined)
        patch.contentHtml = this.sanitizer.sanitize(
          dto.content_html,
          LESSON_TEXT_MAX_BYTES,
          'content_too_large',
        );
      if (dto.auto_complete_on_scroll !== undefined)
        patch.autoCompleteOnScroll = dto.auto_complete_on_scroll;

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
              autoCompleteOnScroll: patch.autoCompleteOnScroll ?? true,
            }),
          );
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
      return textDto(row!);
    });
  }

  // ---- youtube --------------------------------------------------------------

  async getYoutube(lessonId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'youtube', false);
      const row = await m.getRepository(LessonYoutube).findOne({ where: { lessonId } });
      if (!row) throw this.contentNotFound();
      return youtubeDto(row);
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
      const fields = {
        youtubeVideoId: videoId,
        youtubeUrl: dto.youtube_url,
        minWatchPercent: dto.min_watch_percent ?? null,
      };
      const existing = await repo.findOne({ where: { lessonId } });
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
      if (!row) throw this.contentNotFound();
      return externalLinkDto(row);
    });
  }

  async putExternalLink(lessonId: string, dto: PutExternalLinkDto) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lessonOfType(m, lessonId, 'external_link', true);
      this.assertSafeUrl(dto.external_url);

      const repo = m.getRepository(LessonExternalLink);
      const fields = {
        externalUrl: dto.external_url,
        buttonLabel: dto.button_label ?? 'Open Resource',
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

function textDto(r: LessonText) {
  return {
    lesson_id: r.lessonId,
    content_html: r.contentHtml,
    auto_complete_on_scroll: r.autoCompleteOnScroll,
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
