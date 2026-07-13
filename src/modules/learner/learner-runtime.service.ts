// src/modules/learner/learner-runtime.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  NotImplementedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { LessonContentService } from '../courses/services/lesson-content.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { EnrolmentRollupService } from '../enrolments/enrolment-rollup.service';
import { DripService } from '../enrolments/drip.service';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Course } from '../../entities/tenant/course.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { CourseCategory } from '../../entities/tenant/course-category.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { Quiz } from '../../entities/tenant/quiz.entity';
import { AccessTokenPayload } from '../auth/auth.constants';

@Injectable()
export class LearnerRuntimeService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly content: LessonContentService,
    private readonly stream: BunnyStreamService,
    private readonly rollup: EnrolmentRollupService,
    private readonly drip: DripService,
  ) {}

  // ---- §4 home + my-courses -------------------------------------------------

  async home(userId: string, limits: Record<string, number>) {
    return this.tenantDb.runInTenant(async (m) => {
      const enrolments = await m.getRepository(Enrolment).find({ where: { userId } });
      const courseIds = [...new Set(enrolments.map((e) => e.courseId))];
      const courses = courseIds.length ? await m.getRepository(Course).find({ where: { id: In(courseIds) } }) : [];
      const byCourse = new Map(courses.map((c) => [c.id, c]));
      const lessonTitleById = await this.currentLessonMap(m, enrolments);

      const compact = (e: Enrolment) => this.compactCourse(byCourse.get(e.courseId));
      const now = Date.now();

      const continueLearning = enrolments
        .filter((e) => e.status === 'active' && e.lastAccessedAt)
        .sort((a, b) => (b.lastAccessedAt!.getTime()) - (a.lastAccessedAt!.getTime()))
        .slice(0, limits.continue)
        .map((e) => ({
          enrolment_id: e.id,
          course: compact(e),
          progress_percent: Number(e.progressPercent),
          current_lesson: lessonTitleById.get(e.currentLessonId ?? '') ?? null,
          due_date: e.dueDate ? e.dueDate.toISOString() : null,
          last_accessed_at: e.lastAccessedAt!.toISOString(),
        }));

      const dueSoon = enrolments
        .filter((e) => e.status === 'active' && e.dueDate && e.dueDate.getTime() < now + 30 * 86_400_000)
        .sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime())
        .slice(0, limits.due_soon)
        .map((e) => ({
          enrolment_id: e.id,
          course: compact(e),
          progress_percent: Number(e.progressPercent),
          due_date: e.dueDate!.toISOString(),
          days_until_due: Math.ceil((e.dueDate!.getTime() - now) / 86_400_000),
          is_overdue: e.dueDate!.getTime() < now,
        }));

      const recentlyEnrolled = enrolments
        .filter((e) => !e.startedAt)
        .sort((a, b) => b.enrolledAt.getTime() - a.enrolledAt.getTime())
        .slice(0, limits.recently_enrolled)
        .map((e) => ({ enrolment_id: e.id, course: compact(e), enrolled_at: e.enrolledAt.toISOString() }));

      const completed = enrolments
        .filter((e) => e.status === 'completed')
        .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
        .slice(0, limits.completed)
        .map((e) => ({
          enrolment_id: e.id, course: compact(e),
          completed_at: e.completedAt ? e.completedAt.toISOString() : null,
          certificate_available: false,
        }));

      return { continue_learning: continueLearning, due_soon: dueSoon, recently_enrolled: recentlyEnrolled, completed };
    });
  }

  async myCourses(userId: string, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
      const statuses = this.arr(q.status);
      const params: unknown[] = [userId];
      let where = 'e.user_id = $1';
      if (statuses.length) { params.push(statuses); where += ` AND e.status = ANY($${params.length})`; }
      else where += ` AND e.status <> 'cancelled'`;
      if (q.is_overdue === 'true') where += ` AND e.is_overdue = true`;
      if (q.is_overdue === 'false') where += ` AND e.is_overdue = false`;
      if (q.search) { params.push(`%${q.search}%`); where += ` AND c.title ILIKE $${params.length}`; }

      const sortMap: Record<string, string> = {
        enrolled_at: 'e.enrolled_at', last_accessed_at: 'e.last_accessed_at', due_date: 'e.due_date',
        progress_percent: 'e.progress_percent', title: 'c.title',
      };
      const sortCol = sortMap[String(q.sort_by)] ?? 'e.last_accessed_at';
      const dir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

      const from = `FROM enrolments e JOIN courses c ON c.id = e.course_id LEFT JOIN course_categories cat ON cat.id = c.category_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int cnt ${from} WHERE ${where}`, params))[0].cnt);
      params.push(pageSize); params.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT e.*, c.title AS c_title, c.slug AS c_slug, c.cover_image_url AS c_cover, c.short_description AS c_short,
                c.estimated_duration_minutes AS c_duration, c.lesson_count AS c_lessons,
                cat.id AS cat_id, cat.name AS cat_name
         ${from} WHERE ${where} ORDER BY ${sortCol} ${dir} NULLS LAST LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
      return {
        data: (rows as Record<string, unknown>[]).map((r) => ({
          enrolment_id: r.id,
          course: {
            id: r.course_id, title: r.c_title, slug: r.c_slug, cover_image_url: this.coverUrl(r.c_cover as string | null),
            short_description: r.c_short, duration_estimate_minutes: r.c_duration, lesson_count: r.c_lessons,
            category: r.cat_id ? { id: r.cat_id, name: r.cat_name } : null,
          },
          status: r.status, progress_percent: Number(r.progress_percent),
          lessons_completed_count: r.lessons_completed_count, total_required_lessons: r.total_required_lessons,
          due_date: iso(r.due_date), is_overdue: r.is_overdue,
          enrolled_at: iso(r.enrolled_at), started_at: iso(r.started_at), completed_at: iso(r.completed_at),
          last_accessed_at: iso(r.last_accessed_at),
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  // ---- §5 course detail -----------------------------------------------------

  async courseDetail(enrolmentId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, false);
      const ctx = await this.dripContext(m, enrolment, course);
      const mp = await m.query(`SELECT * FROM module_progress WHERE enrolment_id = $1`, [enrolmentId]);
      const mpByModule = new Map<string, Record<string, unknown>>((mp as Record<string, unknown>[]).map((r) => [String(r.module_id), r]));
      const lpByLesson = await this.progressMap(m, enrolmentId);

      const modules = ctx.modules.map((mod, i) => {
        const modLessons = ctx.byModule.get(mod.id) ?? [];
        const mpr = mpByModule.get(mod.id);
        return {
          id: mod.id, title: mod.title, position: i + 1, description: mod.description,
          status: (mpr?.status as string) ?? 'not_started',
          lessons_completed: Number(mpr?.lessons_completed ?? 0),
          total_required_lessons: Number(mpr?.total_required_lessons ?? modLessons.filter((l) => l.isRequired).length),
          completed_at: mpr?.completed_at ? new Date(mpr.completed_at as string).toISOString() : null,
          lessons: modLessons.map((l, j) => {
            const p = lpByLesson.get(l.id);
            const lock = this.drip.evaluate(ctx, l);
            return {
              id: l.id, title: l.title, content_type: l.contentType, is_required: l.isRequired, position: j + 1,
              duration_estimate_minutes: l.estimatedDurationMinutes, description: l.description,
              status: p?.status ?? 'not_started', completion_method: p?.completionMethod ?? null,
              completed_at: p?.completedAt ? p.completedAt.toISOString() : null,
              best_score_percent: p?.bestScorePercent != null ? Number(p.bestScorePercent) : null,
              locked: lock.locked, lock_reason: lock.lock_reason, unlock_at: lock.unlock_at,
            };
          }),
        };
      });

      return {
        enrolment: {
          id: enrolment.id, status: enrolment.status, enrolled_at: enrolment.enrolledAt.toISOString(),
          started_at: enrolment.startedAt ? enrolment.startedAt.toISOString() : null,
          due_date: enrolment.dueDate ? enrolment.dueDate.toISOString() : null,
          is_overdue: enrolment.isOverdue, progress_percent: Number(enrolment.progressPercent),
          current_lesson_id: enrolment.currentLessonId,
        },
        course: {
          id: course.id, title: course.title, slug: course.slug, short_description: course.shortDescription,
          full_description_html: course.fullDescription, cover_image_url: this.coverUrl(course.coverImageStorageKey),
          duration_estimate_minutes: course.estimatedDurationMinutes, drip_mode: course.dripMode,
          completion_rule: 'all_required', certificate_trigger: course.certificateTrigger,
          validity_period_days: course.validityPeriodDays,
        },
        modules,
      };
    });
  }

  // ---- §5 lesson delivery ---------------------------------------------------

  async lessonDetail(enrolmentId: string, lessonId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, false);
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
      if (!lesson) throw this.lessonNotFound();
      const ctx = await this.dripContext(m, enrolment, course);
      const mod = ctx.modules.find((x) => x.id === lesson.moduleId);
      const lock = this.drip.evaluate(ctx, lesson);

      const shell = {
        id: lesson.id, title: lesson.title, content_type: lesson.contentType, is_required: lesson.isRequired,
        position: ctx.flat.findIndex((l) => l.id === lesson.id) + 1,
        duration_estimate_minutes: lesson.estimatedDurationMinutes, description: lesson.description,
        module: mod ? { id: mod.id, title: mod.title, position: ctx.modules.indexOf(mod) + 1 } : null,
      };

      if (lock.locked) {
        return {
          lesson: shell, locked: true, lock_reason: lock.lock_reason, unlock_at: lock.unlock_at,
          blocking_lesson: lock.blocking_lesson, prerequisites: lock.prerequisites,
          prerequisites_progress: lock.prerequisites_progress,
        };
      }

      // lazy-create lesson_progress, bump enrolment last_accessed + current_lesson
      const lp = await this.touchProgress(m, enrolment, lesson, userId);
      const content = await this.lessonContent(m, lesson, userId);
      const idx = ctx.flat.findIndex((l) => l.id === lesson.id);

      return {
        lesson: shell,
        content,
        progress: this.progressView(lesson.contentType, lp),
        navigation: {
          previous_lesson_id: idx > 0 ? ctx.flat[idx - 1].id : null,
          next_lesson_id: idx < ctx.flat.length - 1 ? ctx.flat[idx + 1].id : null,
        },
        locked: false,
      };
    });
  }

  // ---- §6 complete ----------------------------------------------------------

  async complete(enrolmentId: string, lessonId: string, userId: string, method: 'engagement' | 'override') {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true);
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
      if (!lesson) throw this.lessonNotFound();
      if (lesson.contentType === 'quiz')
        throw new UnprocessableEntityException({ error: { code: 'quiz_completion_via_attempt_only', message: 'Quiz lessons complete via a passing attempt.' } });

      const ctx = await this.dripContext(m, enrolment, course);
      const lock = this.drip.evaluate(ctx, lesson);
      if (lock.locked)
        throw new ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });

      const lpRepo = m.getRepository(LessonProgress);
      let lp = await lpRepo.findOne({ where: { enrolmentId, lessonId } });
      const alreadyComplete = lp?.status === 'completed';
      if (!lp) lp = lpRepo.create({ enrolmentId, lessonId, userId, courseId: course.id, status: 'in_progress' });
      const now = new Date();
      lp.firstAccessedAt = lp.firstAccessedAt ?? now;
      lp.lastAccessedAt = now;
      if (!alreadyComplete) {
        lp.status = 'completed';
        lp.completedAt = now;
        lp.completionMethod = method === 'override' ? 'override' : 'engagement';
      }
      await lpRepo.save(lp);

      const { enrolment: updated, modules } = await this.rollup.recompute(m, enrolmentId);
      const modProgress = modules.find((mpr) => mpr.moduleId === lesson.moduleId);
      const idx = ctx.flat.findIndex((l) => l.id === lessonId);
      const nextLessonId = idx >= 0 && idx < ctx.flat.length - 1 ? ctx.flat[idx + 1].id : null;

      const base = {
        lesson_progress: {
          lesson_id: lessonId, status: lp.status, completion_method: lp.completionMethod,
          completed_at: lp.completedAt ? lp.completedAt.toISOString() : null,
        },
        module_progress: modProgress ? {
          module_id: modProgress.moduleId, lessons_completed: modProgress.lessonsCompleted,
          total_required_lessons: modProgress.totalRequiredLessons, status: modProgress.status,
        } : null,
        enrolment: {
          id: updated.id, progress_percent: Number(updated.progressPercent),
          lessons_completed_count: updated.lessonsCompletedCount, status: updated.status,
        },
        course_completed: updated.status === 'completed',
        next_lesson_id: nextLessonId,
      };
      if (base.course_completed) {
        return {
          ...base,
          completed_at: updated.completedAt ? updated.completedAt.toISOString() : now.toISOString(),
          certificate_will_be_available: course.certificateTrigger !== 'none',
        };
      }
      return base;
    });
  }

  // ---- §6 position ----------------------------------------------------------

  async position(enrolmentId: string, lessonId: string, userId: string, body: Record<string, unknown>) {
    await this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true);
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
      if (!lesson) throw this.lessonNotFound();

      const lpRepo = m.getRepository(LessonProgress);
      let lp = await lpRepo.findOne({ where: { enrolmentId, lessonId } });
      if (!lp) lp = lpRepo.create({ enrolmentId, lessonId, userId, courseId: course.id, status: 'in_progress' });
      const now = new Date();
      lp.firstAccessedAt = lp.firstAccessedAt ?? now;
      lp.lastAccessedAt = now;
      const delta = Number(body.time_spent_delta_seconds) || 0;
      lp.timeSpentSeconds = (lp.timeSpentSeconds ?? 0) + Math.max(0, delta);
      const max = (a: number | null | undefined, b: unknown) => Math.max(a ?? 0, Number(b) || 0);

      switch (lesson.contentType) {
        case 'video':
          if (body.position_seconds != null) lp.videoPositionSeconds = Number(body.position_seconds);
          lp.videoMaxSeenSeconds = max(lp.videoMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds);
          break;
        case 'audio':
          if (body.position_seconds != null) lp.audioPositionSeconds = Number(body.position_seconds);
          lp.audioMaxSeenSeconds = max(lp.audioMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds);
          break;
        case 'pdf':
          if (body.last_page != null) lp.pdfLastPage = Number(body.last_page);
          lp.pdfMaxPageReached = max(lp.pdfMaxPageReached, body.max_page_reached ?? body.last_page);
          break;
        case 'image_gallery':
          if (body.position != null) lp.galleryPosition = Number(body.position);
          lp.galleryMaxSeen = max(lp.galleryMaxSeen, body.max_seen ?? body.position);
          break;
        case 'youtube':
          lp.youtubeMaxPercent = max(lp.youtubeMaxPercent, body.max_percent);
          break;
        case 'text':
          if (body.scrolled_to_bottom === true) lp.textScrolledToBottom = true;
          break;
        case 'external_link':
          if (body.link_opened_at) lp.externalLinkOpenedAt = new Date(String(body.link_opened_at));
          if (body.link_confirmed === true) {
            if (!lp.externalLinkOpenedAt)
              throw new UnprocessableEntityException({ error: { code: 'link_not_opened_first', message: 'Open the link before confirming review.' } });
            lp.externalLinkVisited = true;
          }
          break;
        default:
          throw new BadRequestException({ error: { code: 'validation_error', message: 'Position not supported for this content type.' } });
      }
      if (lp.status === 'not_started') lp.status = 'in_progress';
      await lpRepo.save(lp);
      enrolment.currentLessonId = lessonId;
      enrolment.lastAccessedAt = now;
      enrolment.startedAt = enrolment.startedAt ?? now;
      await m.getRepository(Enrolment).save(enrolment);
    });
  }

  // ---- §7A completion summary + certificate ---------------------------------

  async completionSummary(enrolmentId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true, true);
      if (enrolment.status !== 'completed')
        throw new ConflictException({ error: { code: 'not_completed', message: 'This enrolment is not completed.' } });

      const totalLessons = await m.getRepository(Lesson).count({ where: { courseId: course.id, isRequired: true } });
      const completedLessons = await m.getRepository(LessonProgress).count({ where: { enrolmentId, status: 'completed' } });
      const durationDays = enrolment.completedAt
        ? Math.max(1, Math.ceil((enrolment.completedAt.getTime() - enrolment.enrolledAt.getTime()) / 86_400_000))
        : 0;

      let finalQuiz = null;
      if ((course.certificateTrigger === 'on_quiz_pass' || course.certificateTrigger === 'both') && course.certificateQuizId) {
        const q = await m.getRepository(Quiz).findOne({ where: { id: course.certificateQuizId } });
        if (q) {
          const stats = (await m.query(
            `SELECT MAX(score_percent)::float AS best, COUNT(*)::int AS cnt,
                    MAX(submitted_at) FILTER (WHERE passed) AS passed_at
             FROM quiz_attempts WHERE quiz_id = $1 AND user_id = $2 AND status IN ('submitted','timed_out')`,
            [q.id, userId],
          ))[0];
          finalQuiz = {
            quiz_id: q.id, quiz_title: q.title,
            best_score_percent: stats.best != null ? Number(stats.best) : null,
            attempt_count: stats.cnt,
            passed_at: stats.passed_at ? new Date(stats.passed_at).toISOString() : null,
          };
        }
      }

      return {
        enrolment: {
          id: enrolment.id, course_id: course.id, course_title: course.title,
          enrolled_at: enrolment.enrolledAt.toISOString(),
          completed_at: enrolment.completedAt ? enrolment.completedAt.toISOString() : null,
          duration_days: durationDays,
        },
        stats: { lessons_completed: completedLessons, total_lessons: totalLessons, final_quiz: finalQuiz },
        certificate: {
          available: false, // certificate PDF generation ships in M6
          generated_at: null,
          download_url: null,
          expires_at: null,
        },
      };
    });
  }

  certificate(): never {
    throw new NotImplementedException({
      error: { code: 'not_implemented', message: 'Certificate generation ships in M6.', details: { expected_release: '2026-Q4' } },
    });
  }

  // ---- helpers --------------------------------------------------------------

  private async ownedEnrolment(m: EntityManager, enrolmentId: string, userId: string, requireActive: boolean, allowCompleted = true) {
    const enrolment = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
    if (!enrolment) throw this.notFound();
    if (enrolment.userId !== userId)
      throw new ForbiddenException({ error: { code: 'forbidden', message: 'Not your enrolment.' } });
    const course = await m.getRepository(Course).findOne({ where: { id: enrolment.courseId } });
    if (!course) throw this.notFound();
    if (requireActive && enrolment.status !== 'active') {
      if (!(allowCompleted && enrolment.status === 'completed'))
        throw new ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
    } else if (!requireActive && (enrolment.status === 'cancelled' || enrolment.status === 'expired')) {
      throw new ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
    }
    return { enrolment, course };
  }

  private async dripContext(m: EntityManager, enrolment: Enrolment, course: Course) {
    const modules = await m.getRepository(CourseModule).find({ where: { courseId: course.id }, order: { sortOrder: 'ASC' } });
    const lessons = await m.getRepository(Lesson).find({ where: { courseId: course.id }, order: { sortOrder: 'ASC' } });
    const flat: Lesson[] = [];
    const byMod = new Map<string, Lesson[]>();
    for (const l of lessons) { const a = byMod.get(l.moduleId) ?? []; a.push(l); byMod.set(l.moduleId, a); }
    for (const mod of modules) flat.push(...(byMod.get(mod.id) ?? []));
    const completed = new Set(
      (await m.getRepository(LessonProgress).find({ where: { enrolmentId: enrolment.id, status: 'completed' }, select: { lessonId: true } })).map((p) => p.lessonId),
    );
    return this.drip.buildContext({ course, modules, flat, completed, enrolledAt: enrolment.enrolledAt });
  }

  private async progressMap(m: EntityManager, enrolmentId: string) {
    const rows = await m.getRepository(LessonProgress).find({ where: { enrolmentId } });
    return new Map(rows.map((p) => [p.lessonId, p]));
  }

  private async touchProgress(m: EntityManager, enrolment: Enrolment, lesson: Lesson, userId: string): Promise<LessonProgress> {
    const repo = m.getRepository(LessonProgress);
    let lp = await repo.findOne({ where: { enrolmentId: enrolment.id, lessonId: lesson.id } });
    const now = new Date();
    if (!lp) lp = repo.create({ enrolmentId: enrolment.id, lessonId: lesson.id, userId, courseId: lesson.courseId, status: 'in_progress' });
    lp.firstAccessedAt = lp.firstAccessedAt ?? now;
    lp.lastAccessedAt = now;
    if (lp.status === 'not_started') lp.status = 'in_progress';
    lp = await repo.save(lp);
    enrolment.currentLessonId = lesson.id;
    enrolment.lastAccessedAt = now;
    enrolment.startedAt = enrolment.startedAt ?? now;
    await m.getRepository(Enrolment).save(enrolment);
    return lp;
  }

  private async currentLessonMap(m: EntityManager, enrolments: Enrolment[]) {
    const ids = [...new Set(enrolments.map((e) => e.currentLessonId).filter(Boolean) as string[])];
    if (!ids.length) return new Map<string, unknown>();
    const rows = await m.query(
      `SELECT l.id, l.title, l.content_type, mo.title AS module_title
       FROM lessons l LEFT JOIN modules mo ON mo.id = l.module_id WHERE l.id = ANY($1)`,
      [ids],
    );
    return new Map((rows as Record<string, unknown>[]).map((r) => [
      String(r.id),
      { id: r.id, title: r.title, content_type: r.content_type, module_title: r.module_title },
    ]));
  }

  private compactCourse(c?: Course) {
    if (!c) return null;
    return {
      id: c.id, title: c.title, slug: c.slug, cover_image_url: this.coverUrl(c.coverImageStorageKey),
      duration_estimate_minutes: c.estimatedDurationMinutes, lesson_count: c.lessonCount,
    };
  }

  private coverUrl(key: string | null): string | null {
    if (!key) return null;
    try {
      const u = new URL(key);
      if (u.hostname.endsWith('.b-cdn.net')) return `/api/v1/media${u.pathname}`;
      return key; // already absolute
    } catch {
      return `/api/v1/media/${key.replace(/^\/+/, '')}`;
    }
  }

  private async lessonContent(m: EntityManager, lesson: Lesson, userId: string): Promise<Record<string, unknown>> {
    const id = lesson.id;
    switch (lesson.contentType) {
      case 'video': {
        const v = await this.content.getVideo(id);
        if (!v) return { video: null };
        const vid = this.stream.videoIdFromUrl(v.video_url || '');
        const playback = v.video_provider === 'bunny' && this.stream.configured ? this.stream.signedEmbedUrl(vid) : v.video_url;
        return { video: { bunny_video_id: vid, playback_url: playback, duration_seconds: v.duration_seconds, thumbnail_url: null, min_watch_percent: v.min_watch_percent } };
      }
      case 'pdf': {
        const p = await this.content.getPdf(id);
        if (!p) return { pdf: null };
        return { pdf: { storage_url: p.pdf_url, page_count: p.page_count, thumbnail_url: null, min_pages_read: p.min_pages_read } };
      }
      case 'text': {
        const t = await this.content.getText(id);
        return { text: { content_html: t?.content_html ?? '' } };
      }
      case 'audio': {
        const a = await this.content.getAudio(id);
        if (!a) return { audio: null };
        return { audio: { storage_url: a.audio_url, duration_seconds: a.duration_seconds, waveform_peaks: [], min_listen_percent: a.min_listen_percent, thumbnail_url: a.thumbnail_url } };
      }
      case 'image_gallery': {
        const g = await this.content.getGallery(id);
        return {
          gallery: {
            images: (g?.images ?? []).map((im: Record<string, unknown>, i: number) => ({
              id: im.id, storage_url: im.image_url,
              thumbnail_small_url: im.image_url, thumbnail_medium_url: im.image_url, thumbnail_large_url: im.image_url,
              caption: im.caption ?? null, position: i + 1,
            })),
            image_count: g?.image_count ?? (g?.images ?? []).length,
            min_images_viewed: g?.min_images_viewed ?? null,
          },
        };
      }
      case 'youtube': {
        const y = await this.content.getYoutube(id);
        if (!y) return { youtube: null };
        return { youtube: { video_id: y.youtube_video_id, min_watch_percent: y.min_watch_percent } };
      }
      case 'external_link': {
        const e = await this.content.getExternalLink(id);
        if (!e) return { external_link: null };
        return { external_link: { url: e.external_url, link_title: e.button_label, short_description: e.short_description } };
      }
      case 'quiz': {
        const q = await m.getRepository(Quiz).findOne({ where: { lessonId: id } });
        if (!q) return { quiz: null };
        const attempts = await m.query(
          `SELECT passed, submitted_at FROM quiz_attempts WHERE quiz_id = $1 AND user_id = $2 AND status IN ('submitted','timed_out') ORDER BY submitted_at DESC`,
          [q.id, userId],
        );
        return {
          quiz: {
            id: q.id, title: q.title, instructions: q.instructions, pass_mark_percent: q.passMarkPercent,
            max_attempts: q.maxAttempts, cooldown_hours: q.cooldownHours, time_limit_minutes: q.timeLimitMinutes,
            questions_per_screen: q.questionsPerScreen,
            attempts_used: attempts.length,
            last_attempt_passed: attempts.length ? !!attempts[0].passed : null,
          },
        };
      }
      default:
        return {};
    }
  }

  private progressView(type: string, lp: LessonProgress) {
    const base = {
      status: lp.status, time_spent_seconds: lp.timeSpentSeconds ?? 0,
      first_accessed_at: lp.firstAccessedAt ? lp.firstAccessedAt.toISOString() : null,
      last_accessed_at: lp.lastAccessedAt ? lp.lastAccessedAt.toISOString() : null,
    };
    switch (type) {
      case 'video':
        return { ...base, position_seconds: lp.videoPositionSeconds ?? 0, max_seen_seconds: lp.videoMaxSeenSeconds ?? 0 };
      case 'audio':
        return { ...base, position_seconds: lp.audioPositionSeconds ?? 0, max_seen_seconds: lp.audioMaxSeenSeconds ?? 0 };
      case 'pdf':
        return { ...base, last_page: lp.pdfLastPage ?? 1, max_page_reached: lp.pdfMaxPageReached ?? 1 };
      case 'image_gallery':
        return { ...base, position: lp.galleryPosition ?? 0, max_seen: lp.galleryMaxSeen ?? 0 };
      case 'youtube':
        return { ...base, max_percent: lp.youtubeMaxPercent ?? 0 };
      case 'text':
        return { ...base, scrolled_to_bottom: lp.textScrolledToBottom };
      case 'external_link':
        return { ...base, link_opened_at: lp.externalLinkOpenedAt ? lp.externalLinkOpenedAt.toISOString() : null, link_confirmed: lp.externalLinkVisited };
      default:
        return base;
    }
  }

  private arr(v: unknown): string[] {
    if (v == null) return [];
    return Array.isArray(v) ? (v as string[]) : [String(v)];
  }
  private notFound() {
    return new NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
  }
  private lessonNotFound() {
    return new NotFoundException({ error: { code: 'not_found', message: 'Lesson not found in this course.' } });
  }
}
