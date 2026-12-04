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
import { KEEP_UPDATED_AT } from '../../../common/keep-updated-at';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';
import { recalcCourseEnrolments } from './course-enrolments';
import { assertRequiredLessonLeft } from './required-lessons';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { CourseModule } from '../../../entities/tenant/course-module.entity';
import { Course } from '../../../entities/tenant/course.entity';
import { LessonText } from '../../../entities/tenant/lesson-text.entity';
import { LessonTextImage } from '../../../entities/tenant/lesson-text-image.entity';
import { withServedImages } from '../text-images';
import { LessonYoutube } from '../../../entities/tenant/lesson-youtube.entity';
import { LessonExternalLink } from '../../../entities/tenant/lesson-external-link.entity';
import { LessonVideo } from '../../../entities/tenant/lesson-video.entity';
import { LessonPdf } from '../../../entities/tenant/lesson-pdf.entity';
import { LessonAudio } from '../../../entities/tenant/lesson-audio.entity';
import { LessonImageGallery } from '../../../entities/tenant/lesson-image-gallery.entity';
import { Quiz } from '../../../entities/tenant/quiz.entity';
import { newQuizFields } from '../quiz-settings';
import {
  CreateLessonDto,
  MoveLessonDto,
  ReorderLessonsDto,
  UpdateLessonDto,
} from '../dto/lesson.dto';
import { assertRoomToRestore, recomputeCourseStorage } from './course-storage';
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';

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
    private readonly limits: WorkspaceLimitsService,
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
          // OP160 step 11: a new quiz starts with the workspace Quiz defaults.
          quizRepo.create({ ...(await newQuizFields(m)), courseId, lessonId: saved.id, title: dto.title, createdBy: user.sub }),
        );
      }

      await this.recomputeCounts(m, moduleId, courseId);
      // OP169: a new required lesson changes every learner's total, so percentages are re-rolled now
      // (a completed enrolment stays completed, OP96). An optional lesson changes no total.
      if (saved.isRequired) await this.recomputeCourseEnrolments(m, courseId);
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
      // OP176: a published course keeps at least one required lesson.
      if (dto.is_required === false && current.isRequired) await assertRequiredLessonLeft(m, current.courseId, [lessonId]);

      const patch: Partial<Lesson> = {};
      if (dto.title !== undefined) patch.title = dto.title;
      if (dto.description !== undefined) patch.description = dto.description;
      if (dto.is_required !== undefined) patch.isRequired = dto.is_required;
      if (dto.estimated_duration_minutes !== undefined)
        patch.estimatedDurationMinutes = dto.estimated_duration_minutes;
      if (dto.complete_on_open !== undefined) {
        // OP164: a quiz lesson completes only on a pass, so it has no Completion switch.
        if (current.contentType === 'quiz')
          throw new UnprocessableEntityException({
            error: { code: 'quiz_has_no_completion_switch', message: 'A quiz lesson completes when the learner passes it.' },
          });
        patch.completeOnOpen = dto.complete_on_open;
      }
      if (dto.unlock_offset_days !== undefined)
        patch.unlockOffsetDays = dto.unlock_offset_days;
      if (dto.unlock_absolute_at !== undefined)
        patch.unlockAbsoluteAt = dto.unlock_absolute_at
          ? new Date(dto.unlock_absolute_at)
          : null;

      if (Object.keys(patch).length > 0) {
        await repo.update({ id: lessonId }, patch);
        // OP169: Required on or off changes every learner's total. Re-roll at once: a learner who has
        // done every other required lesson completes now (notification, certificate); the others get
        // their new percentage. Before, nothing changed until the learner's next completion.
        if (patch.isRequired !== undefined && patch.isRequired !== current.isRequired)
          await this.recomputeCourseEnrolments(m, current.courseId);
        // OP154: a quiz lesson's quiz carries the lesson's name (learners see it on the quiz page),
        // so a rename renames the quiz too; before, the quiz kept the name the lesson had at creation.
        if (patch.title !== undefined && current.contentType === 'quiz')
          await m.getRepository(Quiz).update({ lessonId }, { title: patch.title });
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
      // OP176: a published course keeps at least one required lesson (checked before the progress rule).
      await assertRequiredLessonLeft(m, current.courseId, [lessonId]);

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
                ? `${progressCount} learner${progressCount === 1 ? ' has' : 's have'} already started or completed this lesson. Deleting it hides it from the course; their progress is kept and the lesson can be restored.`
                : `This lesson can't be deleted because ${progressCount} learner${progressCount === 1 ? ' has' : 's have'} already started or completed it. Learner progress must be preserved.`,
              // force_available tells the admin UI it may offer a confirmed
              // force-delete instead of a dead end.
              details: { learner_progress_count: progressCount, force_available: allowed },
            },
          });
        }
        // Opted-in force delete. The lesson is soft-deleted, so progress rows
        // are left intact — they are what makes a restore meaningful, and
        // nothing references a hidden lesson badly enough to need erasing.
        // Only the "continue where you left off" pointer is cleared, since it
        // would otherwise send a learner to a lesson they can no longer see.
        await m.query(
          `UPDATE enrolments SET current_lesson_id = NULL WHERE current_lesson_id = $1`,
          [lessonId],
        );
        forced = true;
      }

      // Soft delete: the row (and with it any Bunny video reference) is kept so
      // the lesson can be restored. BunnyRetentionService deletes the remote
      // asset once the tenant's retention window lapses, at which point the
      // deletion becomes effectively permanent.
      await repo.softDelete(lessonId);
      await this.recomputeCounts(m, current.moduleId, current.courseId);
      // OP96 (user 1a, 2a): any delete changes the course's lesson total, so every
      // enrolment is re-rolled at once. A learner who has finished all the other lessons
      // completes now (notification and certificate); before, only a forced delete did
      // this and the rest stayed stuck at their old percentage.
      await this.recomputeCourseEnrolments(m, current.courseId);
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

  // ---- soft-delete lifecycle -------------------------------------------------

  /** Lessons deleted but still inside the retention window, newest first. */
  async listDeleted(courseId: string): Promise<
    Array<{
      id: string;
      title: string;
      module_id: string;
      content_type: string;
      deleted_at: string;
      video_purged: boolean;
    }>
  > {
    return this.tenantDb.runInTenant(async (m) => {
      const rows = await m
        .getRepository(Lesson)
        .createQueryBuilder('l')
        .withDeleted()
        .leftJoin('lesson_video', 'v', 'v.lesson_id = l.id')
        .select([
          'l.id AS id',
          'l.title AS title',
          'l.module_id AS module_id',
          'l.content_type AS content_type',
          'l.deleted_at AS deleted_at',
          'v.bunny_purged_at AS bunny_purged_at',
        ])
        .where('l.course_id = :courseId', { courseId })
        .andWhere('l.deleted_at IS NOT NULL')
        .orderBy('l.deleted_at', 'DESC')
        .getRawMany<{
          id: string;
          title: string;
          module_id: string;
          content_type: string;
          deleted_at: Date;
          bunny_purged_at: Date | null;
        }>();

      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        module_id: r.module_id,
        content_type: r.content_type,
        deleted_at: new Date(r.deleted_at).toISOString(),
        // Restoring one of these gives a lesson whose video is gone for good.
        video_purged: !!r.bunny_purged_at,
      }));
    });
  }

  /**
   * Undo a soft delete. Refused once the retention job has purged the lesson's
   * Bunny video: the row could be brought back, but it would render a dead
   * player, and silently restoring a broken lesson is worse than saying no.
   */
  async restore(lessonId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Lesson);
      const lesson = await repo.findOne({ where: { id: lessonId }, withDeleted: true });
      if (!lesson) {
        throw new NotFoundException({
          error: { code: 'lesson_not_found', message: 'Lesson not found.' },
        });
      }
      if (!lesson.deletedAt) return; // already live — idempotent

      await this.assertCourseMutable(m, lesson.courseId);

      const purged = await m.query(
        `SELECT bunny_purged_at FROM lesson_video WHERE lesson_id = $1`,
        [lessonId],
      );
      if (purged[0]?.bunny_purged_at) {
        throw new ConflictException({
          error: {
            code: 'lesson_video_purged',
            message:
              'This lesson cannot be restored: its video was permanently deleted from storage after the retention period. Re-create the lesson and upload the video again.',
          },
        });
      }
      // OP79: past the retention days its files are being removed too.
      if (lesson.filesQueuedAt) {
        throw new ConflictException({
          error: {
            code: 'lesson_files_purged',
            message:
              'This lesson cannot be restored: its files were removed from storage after the retention period. Re-create the lesson and upload its files again.',
          },
        });
      }

      // SEC68: the lesson's files count again, so they must fit (same rule as a course restore).
      await assertRoomToRestore(m, this.limits, Number(lesson.storageBytes) || 0);

      await repo.restore(lessonId);
      await this.recomputeCounts(m, lesson.moduleId, lesson.courseId);
      // OP96: the lesson counts again, so percentages are re-rolled (a completed enrolment stays completed).
      await this.recomputeCourseEnrolments(m, lesson.courseId);
      await this.audit.logWith(m, {
        action: 'lesson.restored',
        category: 'lesson',
        entityType: 'lesson',
        entityId: lessonId,
        entityLabel: lesson.title,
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
    await recalcCourseEnrolments(m, this.rollup, courseId);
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
        await repo.update({ id: dto.lesson_ids[i] }, { sortOrder: i, updatedAt: KEEP_UPDATED_AT });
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
      // OP169 (user 2026-12-03 a): the learners' per-module counts follow the lesson to its new module.
      if (dto.target_module_id !== current.moduleId) await this.recomputeCourseEnrolments(m, current.courseId);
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
      complete_on_open: lesson.completeOnOpen,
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
        // LF40: stored image addresses become links that work now.
        const images = r ? await m.getRepository(LessonTextImage).find({ where: { lessonId } }) : [];
        return {
          content: r
            ? {
                lesson_id: r.lessonId,
                content_html: withServedImages(r.contentHtml, images.map((i) => i.storageKey)),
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
    await m.getRepository(Course).update({ id: courseId }, { lessonCount });
    await recomputeCourseStorage(m, courseId); // LF22: modules + the course's own bytes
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
