// src/modules/courses/lessons/lessons.service.ts
import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EntityManager, Repository } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { CourseModule } from '../../../entities/tenant/course-module.entity';
import { Course } from '../../../entities/tenant/course.entity';
import { LessonText } from '../../../entities/tenant/lesson-text.entity';
import { LessonYoutube } from '../../../entities/tenant/lesson-youtube.entity';
import { LessonExternalLink } from '../../../entities/tenant/lesson-external-link.entity';
import { LessonVideo } from '../../../entities/tenant/lesson-video.entity';
import { LessonPdf } from '../../../entities/tenant/lesson-pdf.entity';
import { LessonAudio } from '../../../entities/tenant/lesson-audio.entity';
import { LessonImageGallery } from '../../../entities/tenant/lesson-image-gallery.entity';
import { Quiz } from '../../../entities/tenant/quiz.entity';
import {
  CreateLessonDto,
  MoveLessonDto,
  ReorderLessonsDto,
  UpdateLessonDto,
} from '../dto/lesson.dto';

interface AuthUser {
  sub: string;
  roles: string[];
}

@Injectable()
export class LessonsService {
  constructor(
    private readonly audit: AuditService,
    private readonly tenantDb: TenantDataSourceService,
    private readonly rollup: EnrolmentRollupService,
  ) {}

  async create(moduleId: string, dto: CreateLessonDto, user: AuthUser) {
    return this.tenantDb.runInTenant(async (m) => {
      const lessonRepo = m.getRepository(Lesson);
      const courseId = await this.moduleCourse(m, moduleId);
      await this.assertCourseMutable(m, courseId);
      const sortOrder = dto.sort_order ?? (await this.nextSortOrder(lessonRepo, moduleId));
      const saved = await lessonRepo.save(
        lessonRepo.create({
          moduleId,
          courseId,
          contentType: dto.content_type,
          title: dto.title,
          description: dto.description ?? null,
          sortOrder,
          isRequired: dto.is_required ?? true,
          estimatedDurationMinutes: dto.estimated_duration_minutes ?? null,
          completionCriteria: dto.completion_criteria ?? 'mark_complete',
          unlockOffsetDays: dto.unlock_offset_days ?? null,
          unlockAbsoluteAt: dto.unlock_absolute_at ? new Date(dto.unlock_absolute_at) : null,
        }),
      );

      // Auto-create sub-rows the spec requires on lesson creation.
      if (dto.content_type === 'text') {
        const textRepo = m.getRepository(LessonText);
        await textRepo.save(textRepo.create({ lessonId: saved.id, contentHtml: '' }));
      } else if (dto.content_type === 'quiz') {
        const quizRepo = m.getRepository(Quiz);
        await quizRepo.save(
          quizRepo.create({ courseId, lessonId: saved.id, title: dto.title, createdBy: user.sub }),
        );
      }

      await this.recomputeCounts(m, moduleId, courseId);
      await this.audit.logWith(m, {
        action: 'lesson.created',
        category: 'lesson',
        entityType: 'lesson',
        entityId: saved.id,
        entityLabel: dto.title,
        details: { content_type: dto.content_type },
      });
      return this.buildDetail(m, saved.id);
    });
  }

  async get(lessonId: string) {
    return this.tenantDb.runInTenant((m) => this.buildDetail(m, lessonId));
  }

  async update(lessonId: string, dto: UpdateLessonDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Lesson);
      const current = await this.getRow(repo, lessonId);
      await this.assertCourseMutable(m, current.courseId);

      const patch: Partial<Lesson> = {};
      if (dto.title !== undefined) patch.title = dto.title;
      if (dto.description !== undefined) patch.description = dto.description;
      if (dto.is_required !== undefined) patch.isRequired = dto.is_required;
      if (dto.estimated_duration_minutes !== undefined)
        patch.estimatedDurationMinutes = dto.estimated_duration_minutes;
      if (dto.completion_criteria !== undefined)
        patch.completionCriteria = dto.completion_criteria;
      if (dto.unlock_offset_days !== undefined)
        patch.unlockOffsetDays = dto.unlock_offset_days;
      if (dto.unlock_absolute_at !== undefined)
        patch.unlockAbsoluteAt = dto.unlock_absolute_at
          ? new Date(dto.unlock_absolute_at)
          : null;

      if (Object.keys(patch).length > 0) {
        await repo.update({ id: lessonId }, patch);
        await this.audit.logWith(m, {
          action: 'lesson.updated',
          category: 'lesson',
          entityType: 'lesson',
          entityId: lessonId,
          entityLabel: dto.title ?? current.title,
        });
      }
      return this.buildDetail(m, lessonId);
    });
  }

  async remove(lessonId: string, force = false): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Lesson);
      const current = await this.getRow(repo, lessonId);
      await this.assertCourseMutable(m, current.courseId);

      // Learners have progress on this lesson → FK RESTRICT would surface a raw
      // DB error. Give a clear, actionable message instead. The tenant-level
      // master switch (allow_lesson_delete_with_progress) plus an explicit
      // force=true unlocks deletion — force alone is not enough, so a stale
      // client can never erase progress on a tenant that hasn't opted in.
      const progress = await m.query(
        `SELECT COUNT(*)::int c FROM lesson_progress WHERE lesson_id = $1`,
        [lessonId],
      );
      const progressCount: number = progress[0].c;
      let forced = false;
      if (progressCount > 0) {
        const allowed = await this.forceDeleteAllowed(m);
        if (!allowed || !force) {
          throw new ConflictException({
            error: {
              code: 'lesson_has_learner_progress',
              message: allowed
                ? `${progressCount} learner${progressCount === 1 ? ' has' : 's have'} already started or completed this lesson. Deleting it will erase their progress on it.`
                : `This lesson can't be deleted because ${progressCount} learner${progressCount === 1 ? ' has' : 's have'} already started or completed it. Learner progress must be preserved.`,
              // force_available tells the admin UI it may offer a confirmed
              // force-delete instead of a dead end.
              details: { learner_progress_count: progressCount, force_available: allowed },
            },
          });
        }
        // Opted-in force delete: erase progress data that references the lesson.
        // Certificates and other audit artefacts are never touched — if any
        // remain, the 23503 fallback below still refuses the delete.
        await m.query(`UPDATE enrolments SET current_lesson_id = NULL WHERE current_lesson_id = $1`, [lessonId]);
        await m.query(`DELETE FROM lesson_progress WHERE lesson_id = $1`, [lessonId]);
        // Quiz lessons: attempts block the quiz cascade (answers/flags cascade off attempts).
        await m.query(
          `DELETE FROM quiz_attempts WHERE quiz_id IN (SELECT id FROM quizzes WHERE lesson_id = $1)`,
          [lessonId],
        );
        forced = true;
      }

      // FK ON DELETE CASCADE removes the content sub-row.
      // NOTE: Bunny media cleanup is enqueued in the media-pipeline pass (deferred).
      try {
        await repo.delete({ id: lessonId });
      } catch (err) {
        // Belt-and-braces: any other FK reference (23503) → friendly conflict.
        if ((err as { driverError?: { code?: string } })?.driverError?.code === '23503') {
          throw new ConflictException({
            error: { code: 'lesson_in_use', message: "This lesson can't be deleted because other records still reference it." },
          });
        }
        throw err;
      }
      await this.recomputeCounts(m, current.moduleId, current.courseId);
      // A forced delete changed learner progress totals — re-roll every enrolment
      // on the course so stored percentages (and completions) stay truthful.
      if (forced) await this.recomputeCourseEnrolments(m, current.courseId);
      await this.audit.logWith(m, {
        action: 'lesson.deleted',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        entityLabel: current.title,
        ...(forced ? { details: { forced: true, erased_progress_rows: progressCount } } : {}),
      });
    });
  }

  /** Tenant master switch for deleting lessons that already have learner progress. */
  private async forceDeleteAllowed(m: EntityManager): Promise<boolean> {
    const row = await m.query(`SELECT allow_lesson_delete_with_progress v FROM tenant_settings LIMIT 1`);
    return row[0]?.v === true;
  }

  /** Recompute rollups for every enrolment on the course (totals just changed). */
  private async recomputeCourseEnrolments(m: EntityManager, courseId: string): Promise<void> {
    const rows: { id: string }[] = await m.query(`SELECT id FROM enrolments WHERE course_id = $1`, [courseId]);
    for (const r of rows) {
      await this.rollup.recompute(m, r.id);
    }
  }

  async reorder(moduleId: string, dto: ReorderLessonsDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Lesson);
      const courseId = await this.moduleCourse(m, moduleId);
      await this.assertCourseMutable(m, courseId);
      const current = await repo.find({ where: { moduleId }, select: { id: true } });
      const currentIds = current.map((r) => r.id).sort();
      const suppliedIds = [...dto.lesson_ids].sort();
      if (
        currentIds.length !== suppliedIds.length ||
        JSON.stringify(currentIds) !== JSON.stringify(suppliedIds)
      ) {
        throw new ConflictException({
          error: {
            code: 'lesson_set_mismatch',
            message: 'Supplied lesson set does not match the module.',
            details: { expected_ids: currentIds, received_ids: suppliedIds },
          },
        });
      }
      for (let i = 0; i < dto.lesson_ids.length; i++) {
        await repo.update({ id: dto.lesson_ids[i] }, { sortOrder: i });
      }
      await this.audit.logWith(m, {
        action: 'lessons.reordered',
        category: 'module',
        entityType: 'module',
        entityId: moduleId,
      });
      const rows = await repo.find({ where: { moduleId }, order: { sortOrder: 'ASC' } });
      return Promise.all(rows.map((r) => this.buildDetail(m, r.id)));
    });
  }

  async move(lessonId: string, dto: MoveLessonDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Lesson);
      const current = await this.getRow(repo, lessonId);
      await this.assertCourseMutable(m, current.courseId);
      const targetCourseId = await this.moduleCourse(m, dto.target_module_id);
      if (targetCourseId !== current.courseId) {
        throw new UnprocessableEntityException({
          error: {
            code: 'cross_course_move_forbidden',
            message: 'Lessons can only move within the same course.',
          },
        });
      }
      const sortOrder =
        dto.sort_order ?? (await this.nextSortOrder(repo, dto.target_module_id));
      await repo.update(
        { id: lessonId },
        { moduleId: dto.target_module_id, sortOrder },
      );
      await this.recomputeModule(m, current.moduleId);
      await this.recomputeModule(m, dto.target_module_id);
      await this.audit.logWith(m, {
        action: 'lesson.moved',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        entityLabel: current.title,
        details: { from_module: current.moduleId, to_module: dto.target_module_id },
      });
      return this.buildDetail(m, lessonId);
    });
  }

  private async buildDetail(m: EntityManager, lessonId: string) {
    const lesson = await this.getRow(m.getRepository(Lesson), lessonId);
    const { content, complete } = await this.loadContent(m, lesson);
    return {
      id: lesson.id,
      module_id: lesson.moduleId,
      course_id: lesson.courseId,
      content_type: lesson.contentType,
      title: lesson.title,
      description: lesson.description,
      sort_order: lesson.sortOrder,
      is_required: lesson.isRequired,
      estimated_duration_minutes: lesson.estimatedDurationMinutes,
      completion_criteria: lesson.completionCriteria,
      unlock_offset_days: lesson.unlockOffsetDays,
      unlock_absolute_at: lesson.unlockAbsoluteAt
        ? new Date(lesson.unlockAbsoluteAt).toISOString()
        : null,
      storage_bytes: Number(lesson.storageBytes),
      content_complete: complete,
      content,
      created_at: new Date(lesson.createdAt).toISOString(),
      updated_at: new Date(lesson.updatedAt).toISOString(),
    };
  }

  private async loadContent(
    m: EntityManager,
    lesson: Lesson,
  ): Promise<{ content: unknown; complete: boolean }> {
    const lessonId = lesson.id;
    switch (lesson.contentType) {
      case 'text': {
        const r = await m.getRepository(LessonText).findOne({ where: { lessonId } });
        return {
          content: r
            ? {
                lesson_id: r.lessonId,
                content_html: r.contentHtml,
                auto_complete_on_scroll: r.autoCompleteOnScroll,
              }
            : null,
          complete: !!r && r.contentHtml.trim() !== '',
        };
      }
      case 'youtube': {
        const r = await m.getRepository(LessonYoutube).findOne({ where: { lessonId } });
        return {
          content: r
            ? {
                lesson_id: r.lessonId,
                youtube_video_id: r.youtubeVideoId,
                youtube_url: r.youtubeUrl,
                min_watch_percent: r.minWatchPercent,
                embed_url: `https://www.youtube.com/embed/${r.youtubeVideoId}`,
              }
            : null,
          complete: !!r,
        };
      }
      case 'external_link': {
        const r = await m
          .getRepository(LessonExternalLink)
          .findOne({ where: { lessonId } });
        return {
          content: r
            ? {
                lesson_id: r.lessonId,
                external_url: r.externalUrl,
                button_label: r.buttonLabel,
                short_description: r.shortDescription,
              }
            : null,
          complete: !!r,
        };
      }
      case 'quiz': {
        const r = await m
          .getRepository(Quiz)
          .findOne({ where: { lessonId }, select: { id: true, questionCount: true } });
        return {
          content: r ? { quiz_id: r.id, question_count: r.questionCount } : null,
          complete: !!r && r.questionCount > 0,
        };
      }
      case 'video': {
        const r = await m.getRepository(LessonVideo).findOne({ where: { lessonId } });
        return { content: r, complete: !!r };
      }
      case 'pdf': {
        const r = await m.getRepository(LessonPdf).findOne({ where: { lessonId } });
        return { content: r, complete: !!r };
      }
      case 'audio': {
        const r = await m.getRepository(LessonAudio).findOne({ where: { lessonId } });
        return { content: r, complete: !!r };
      }
      case 'image_gallery': {
        const r = await m
          .getRepository(LessonImageGallery)
          .findOne({ where: { lessonId } });
        return { content: r, complete: !!r && r.imageCount > 0 };
      }
      default:
        return { content: null, complete: false };
    }
  }

  private async nextSortOrder(
    repo: Repository<Lesson>,
    moduleId: string,
  ): Promise<number> {
    const raw = await repo
      .createQueryBuilder('l')
      .select('COALESCE(MAX(l.sort_order), -1) + 1', 'next')
      .where('l.module_id = :moduleId', { moduleId })
      .getRawOne<{ next: number }>();
    return Number(raw?.next ?? 0);
  }

  private async getRow(repo: Repository<Lesson>, lessonId: string): Promise<Lesson> {
    const row = await repo.findOne({ where: { id: lessonId } });
    if (!row)
      throw new NotFoundException({
        error: { code: 'lesson_not_found', message: 'Lesson not found.' },
      });
    return row;
  }

  private async moduleCourse(m: EntityManager, moduleId: string): Promise<string> {
    const mod = await m
      .getRepository(CourseModule)
      .findOne({ where: { id: moduleId }, select: { id: true, courseId: true } });
    if (!mod)
      throw new NotFoundException({
        error: { code: 'module_not_found', message: 'Module not found.' },
      });
    return mod.courseId;
  }

  private async assertCourseMutable(m: EntityManager, courseId: string): Promise<void> {
    const course = await m
      .getRepository(Course)
      .findOne({ where: { id: courseId }, select: { id: true, status: true } });
    if (!course)
      throw new NotFoundException({
        error: { code: 'course_not_found', message: 'Course not found.' },
      });
    if (course.status === 'archived')
      throw new GoneException({
        error: { code: 'course_archived', message: 'Archived courses are read-only.' },
      });
  }

  private async recomputeCounts(
    m: EntityManager,
    moduleId: string,
    courseId: string,
  ): Promise<void> {
    await this.recomputeModule(m, moduleId);
    const lessonCount = await m.getRepository(Lesson).count({ where: { courseId } });
    const storage = await m
      .getRepository(CourseModule)
      .createQueryBuilder('m')
      .select('COALESCE(SUM(m.storage_bytes), 0)', 'sum')
      .where('m.course_id = :courseId', { courseId })
      .getRawOne<{ sum: string }>();
    await m
      .getRepository(Course)
      .update({ id: courseId }, { lessonCount, storageBytes: storage?.sum ?? '0' });
  }

  private async recomputeModule(m: EntityManager, moduleId: string): Promise<void> {
    const lessonRepo = m.getRepository(Lesson);
    const lessonCount = await lessonRepo.count({ where: { moduleId } });
    const storage = await lessonRepo
      .createQueryBuilder('l')
      .select('COALESCE(SUM(l.storage_bytes), 0)', 'sum')
      .where('l.module_id = :moduleId', { moduleId })
      .getRawOne<{ sum: string }>();
    await m
      .getRepository(CourseModule)
      .update({ id: moduleId }, { lessonCount, storageBytes: storage?.sum ?? '0' });
  }
}
