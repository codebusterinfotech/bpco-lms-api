// src/modules/learner/progress.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { LessonVideo } from '../../entities/tenant/lesson-video.entity';
import { LessonAudio } from '../../entities/tenant/lesson-audio.entity';
import { LessonPdf } from '../../entities/tenant/lesson-pdf.entity';
import { LessonImageGallery } from '../../entities/tenant/lesson-image-gallery.entity';
import { LessonYoutube } from '../../entities/tenant/lesson-youtube.entity';
import { ProgressEventDto } from './dto/progress-event.dto';

@Injectable()
export class ProgressService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /**
   * Record a learner progress event for a lesson. Upserts lesson_progress,
   * auto-detects completion against the content's threshold, and recomputes the
   * enrolment's overall progress. Auto-creates a `self` enrolment if the learner
   * isn't yet enrolled (no separate enrolment endpoint exists yet).
   */
  async recordEvent(lessonId: string, userId: string, dto: ProgressEventDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId } });
      if (!lesson) {
        throw new NotFoundException({
          error: { code: 'lesson_not_found', message: 'Lesson not found.' },
        });
      }
      const enrolment = await this.resolveEnrolment(m, userId, lesson.courseId);
      const progress = await this.upsertProgress(m, enrolment.id, lesson, userId, dto);

      // recompute enrolment rollup
      await this.recomputeEnrolment(m, enrolment, lesson.courseId, lessonId);

      return {
        lesson_id: lessonId,
        status: progress.status,
        completed_at: progress.completedAt ? progress.completedAt.toISOString() : null,
        time_spent_seconds: progress.timeSpentSeconds,
        enrolment: {
          id: enrolment.id,
          status: enrolment.status,
          progress_percent: Number(enrolment.progressPercent),
          lessons_completed_count: enrolment.lessonsCompletedCount,
          total_required_lessons: enrolment.totalRequiredLessons,
        },
      };
    });
  }

  // ---- helpers --------------------------------------------------------------

  private async resolveEnrolment(m: EntityManager, userId: string, courseId: string): Promise<Enrolment> {
    const repo = m.getRepository(Enrolment);
    const existing = await repo.findOne({ where: { userId, courseId, status: 'active' } });
    if (existing) return existing;
    const totalRequired = await m
      .getRepository(Lesson)
      .count({ where: { courseId, isRequired: true } });
    return repo.save(
      repo.create({
        courseId,
        userId,
        sourceType: 'self',
        enrolledBy: userId,
        status: 'active',
        startedAt: new Date(),
        totalRequiredLessons: totalRequired,
      }),
    );
  }

  private async upsertProgress(
    m: EntityManager,
    enrolmentId: string,
    lesson: Lesson,
    userId: string,
    dto: ProgressEventDto,
  ): Promise<LessonProgress> {
    const repo = m.getRepository(LessonProgress);
    let p = await repo.findOne({ where: { enrolmentId, lessonId: lesson.id } });
    if (!p) {
      p = repo.create({
        enrolmentId,
        lessonId: lesson.id,
        userId,
        courseId: lesson.courseId,
        status: 'not_started',
      });
    }
    const now = new Date();
    p.firstAccessedAt = p.firstAccessedAt ?? now;
    p.lastAccessedAt = now;
    p.timeSpentSeconds = (p.timeSpentSeconds ?? 0) + (dto.timeSpentSeconds ?? 0);

    const max = (a: number | null | undefined, b: number | null | undefined) =>
      Math.max(a ?? 0, b ?? 0);

    switch (lesson.contentType) {
      case 'video':
        if (dto.positionSeconds != null) p.videoPositionSeconds = dto.positionSeconds;
        p.videoMaxSeenSeconds = max(p.videoMaxSeenSeconds, dto.maxSeenSeconds ?? dto.positionSeconds);
        break;
      case 'audio':
        if (dto.positionSeconds != null) p.audioPositionSeconds = dto.positionSeconds;
        p.audioMaxSeenSeconds = max(p.audioMaxSeenSeconds, dto.maxSeenSeconds ?? dto.positionSeconds);
        break;
      case 'pdf':
        if (dto.page != null) p.pdfLastPage = dto.page;
        p.pdfMaxPageReached = max(p.pdfMaxPageReached, dto.maxPage ?? dto.page);
        break;
      case 'image_gallery':
        if (dto.galleryIndex != null) p.galleryPosition = dto.galleryIndex;
        p.galleryMaxSeen = max(p.galleryMaxSeen, dto.galleryMaxSeen ?? dto.galleryIndex);
        break;
      case 'text':
        if (dto.scrolledToBottom) p.textScrolledToBottom = true;
        break;
      case 'youtube':
        p.youtubeMaxPercent = max(p.youtubeMaxPercent, dto.youtubeMaxPercent);
        break;
      case 'external_link':
        if (dto.linkVisited) p.externalLinkVisited = true;
        break;
      default:
        break; // quiz completion is driven by attempts, not progress events
    }

    if (p.status !== 'completed') p.status = 'in_progress';
    if (p.status !== 'completed' && (await this.isComplete(m, lesson, p))) {
      p.status = 'completed';
      p.completedAt = now;
    }
    return repo.save(p);
  }

  /** Content-threshold completion check (mirrors the preview completionRule). */
  private async isComplete(m: EntityManager, lesson: Lesson, p: LessonProgress): Promise<boolean> {
    switch (lesson.contentType) {
      case 'video': {
        const v = await m.getRepository(LessonVideo).findOne({ where: { lessonId: lesson.id } });
        if (!v?.durationSeconds) return false;
        const pct = ((p.videoMaxSeenSeconds ?? 0) / v.durationSeconds) * 100;
        return pct >= (v.minWatchPercent ?? 90);
      }
      case 'audio': {
        const a = await m.getRepository(LessonAudio).findOne({ where: { lessonId: lesson.id } });
        if (!a?.durationSeconds) return false;
        const pct = ((p.audioMaxSeenSeconds ?? 0) / a.durationSeconds) * 100;
        return pct >= (a.minListenPercent ?? 80);
      }
      case 'pdf': {
        const pdf = await m.getRepository(LessonPdf).findOne({ where: { lessonId: lesson.id } });
        // Per-lesson min_pages_read gates completion; falls back to "read every page".
        return !!pdf?.pageCount && (p.pdfMaxPageReached ?? 0) >= (pdf.minPagesRead ?? pdf.pageCount);
      }
      case 'image_gallery': {
        const g = await m.getRepository(LessonImageGallery).findOne({ where: { lessonId: lesson.id } });
        // Per-lesson min_images_viewed gates completion; falls back to "view every image".
        return !!g?.imageCount && (p.galleryMaxSeen ?? -1) >= (g.minImagesViewed ?? g.imageCount) - 1;
      }
      case 'text':
        return p.textScrolledToBottom;
      case 'youtube': {
        const y = await m.getRepository(LessonYoutube).findOne({ where: { lessonId: lesson.id } });
        return (p.youtubeMaxPercent ?? 0) >= (y?.minWatchPercent ?? 90);
      }
      case 'external_link':
        return p.externalLinkVisited;
      default:
        return false;
    }
  }

  private async recomputeEnrolment(
    m: EntityManager,
    enrolment: Enrolment,
    courseId: string,
    currentLessonId: string,
  ): Promise<void> {
    const requiredIds = (
      await m.getRepository(Lesson).find({ where: { courseId, isRequired: true }, select: { id: true } })
    ).map((l) => l.id);
    const total = requiredIds.length;
    const completed = total
      ? await m.getRepository(LessonProgress).count({
          where: { enrolmentId: enrolment.id, status: 'completed', lessonId: In(requiredIds) },
        })
      : 0;
    const pct = total ? Math.round((completed / total) * 10000) / 100 : 0;

    enrolment.totalRequiredLessons = total;
    enrolment.lessonsCompletedCount = completed;
    enrolment.progressPercent = String(pct);
    enrolment.currentLessonId = currentLessonId;
    enrolment.lastAccessedAt = new Date();
    enrolment.startedAt = enrolment.startedAt ?? new Date();
    if (total > 0 && completed >= total && enrolment.status === 'active') {
      enrolment.status = 'completed';
      enrolment.completedAt = enrolment.completedAt ?? new Date();
    }
    await m.getRepository(Enrolment).save(enrolment);
  }
}
