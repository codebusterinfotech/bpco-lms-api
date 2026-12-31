// src/modules/learner/learner-runtime.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  NotImplementedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isTakenBack, TAKEN_BACK_SQL } from '../enrolments/taken-back';
import { workspaceTimeZone } from '../../common/workspace-time-zone';
import { EntityManager, In } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { LessonContentService } from '../courses/services/lesson-content.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { servedMediaUrl } from '../../common/media-url';
import { EnrolmentRollupService } from '../enrolments/enrolment-rollup.service';
import { CertificateRequestsService } from '../certificates/certificate-requests.service';
import { DripService, LockState } from '../enrolments/drip.service';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Course } from '../../entities/tenant/course.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { lessonProgressRow } from './lesson-progress-row';
import { Quiz } from '../../entities/tenant/quiz.entity';
import { mediaLengths } from '../courses/media-length';
import { attemptLimit, cooldownEndsAt, loadQuizGrants } from './quiz-attempt-limits';
import { isPastValidity } from './enrolment-state';
import { readLinkClick, signLinkClick } from './link-click-token';
import { getTenantSchemaOrThrow } from '../../common/context/async-context';

// SEC40: how fast watched time may grow on the server. The fastest player speed is 2x,
// and a gap between saves counts only up to a minute, so a sleeping laptop earns nothing.
const MAX_PLAY_SPEED = 2;
const MAX_SAVE_GAP_SECONDS = 60;
// OP238 (user 2026-12-06): time a save may count but does not use carries forward, up to what one
// save could count (60 s of real time at 2x), so a late save followed by one on time loses nothing.
const MAX_PLAY_ALLOWANCE_SECONDS = MAX_SAVE_GAP_SECONDS * MAX_PLAY_SPEED;
// Whole-percent rounding in the browser must not refuse someone who just reached the rule.
const PERCENT_ROUNDING = 1;
const MAX_INT = 2_000_000_000;

/**
 * OP200: what the server counts for a video or audio lesson, the same sums for the save reply and
 * for Mark complete. With no length known, only that it was played can be checked (SEC40).
 */
export function mediaCount(counted: number, length: number | null | undefined, required: number) {
  if (!length) return { counted_seconds: counted, length_seconds: null, percent: null, required_percent: required, ready: counted > 0 };
  const percent = (counted / length) * 100;
  return { counted_seconds: counted, length_seconds: length, percent: Math.round(percent * 10) / 10, required_percent: required, ready: percent + PERCENT_ROUNDING >= required };
}

/** OP200: real time still to play at normal speed before the rule is met (at least 1), for a known length. */
export function remainingSeconds(counted: number, length: number, required: number): number {
  return Math.max(1, Math.ceil((length * (required - PERCENT_ROUNDING)) / 100 - counted - 1e-9));
}

/** OP200: "About 40 seconds more." under a minute and a half, else whole minutes, rounded up. */
export function aboutMore(seconds: number): string {
  if (seconds < 90) return `About ${seconds} ${seconds === 1 ? 'second' : 'seconds'} more.`;
  return `About ${Math.ceil(seconds / 60)} minutes more.`;
}

/**
 * OP180: the places (0-based, today's order) of the gallery images the learner opened, the first
 * image always included (it is on screen when the lesson opens). Ids of images since deleted
 * drop out; a reordered image keeps its tick.
 */
export function gallerySeenIndexes(seenIds: readonly string[] | null | undefined, images: ReadonlyArray<{ id: string }>): number[] {
  const seen = new Set(seenIds ?? []);
  return images.flatMap((im, i) => (i === 0 || seen.has(im.id) ? [i] : []));
}

/** A number the browser sent: zero or more and fits the column, or null. */
const safeNumber = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n >= 0 ? Math.min(n, MAX_INT) : null;
};

/**
 * OP210 (answers 2026-12-05): after a re-enrol the learner has two enrolments of one course. The
 * older one is hidden from My Courses and Home while a newer one exists that is not cancelled; if
 * the newer one is cancelled, the older one shows again. Its own link still opens it.
 */
export function isSuperseded(e: Pick<Enrolment, 'courseId' | 'enrolledAt' | 'id'>, all: Pick<Enrolment, 'courseId' | 'enrolledAt' | 'status' | 'id'>[]): boolean {
  return all.some((n) => n.id !== e.id && n.courseId === e.courseId && n.status !== 'cancelled' && n.enrolledAt.getTime() > e.enrolledAt.getTime());
}
/** The same rule for SQL over `enrolments e`. */
const NOT_SUPERSEDED_SQL = `NOT EXISTS (SELECT 1 FROM enrolments n WHERE n.user_id = e.user_id AND n.course_id = e.course_id
  AND n.id <> e.id AND n.status <> 'cancelled' AND n.enrolled_at > e.enrolled_at)`;

/**
 * OP215: a PDF's "minimum pages" rule, never above the file's page count (like the gallery's
 * minimum images). A replacement file already corrects the stored rule; this covers any row
 * stored before that. null = every page.
 */
export function pdfMinPages(p: { min_pages_read: number | null; page_count: number | null }): number | null {
  if (p.min_pages_read == null) return null;
  return p.page_count != null && p.page_count > 0 ? Math.min(p.min_pages_read, p.page_count) : p.min_pages_read;
}

@Injectable()
export class LearnerRuntimeService {
  private readonly logger = new Logger(LearnerRuntimeService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly content: LessonContentService,
    private readonly stream: BunnyStreamService,
    private readonly rollup: EnrolmentRollupService,
    private readonly drip: DripService,
    private readonly certRequests: CertificateRequestsService,
  ) {}

  // ---- Sidebar (user 2026-11-14): show "Certificates" only when it is of use ----------
  /**
   * Certificates are switched on for the workspace AND the learner holds one (not revoked)
   * or has a course that gives one (not cancelled, course not deleted). Else the link is noise.
   * OP175: "gives one" is the course's own switch, issues_certificate.
   */
  async nav(userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const [t] = await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = current_schema()`);
      if (t && t.certificates_enabled === false) return { show_certificates: false };
      const [r] = await m.query(
        `SELECT EXISTS (SELECT 1 FROM certificates WHERE user_id = $1 AND is_revoked = false)
             OR EXISTS (SELECT 1 FROM enrolments e JOIN courses c ON c.id = e.course_id
                         WHERE e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL
                           AND c.issues_certificate = true) AS show`,
        [userId],
      );
      return { show_certificates: !!r?.show };
    });
  }

  // ---- §4 home + my-courses -------------------------------------------------

  async home(userId: string, limits: Record<string, number>) {
    return this.tenantDb.runInTenant(async (m) => {
      const allEnrolments = await m.getRepository(Enrolment).find({ where: { userId } });
      const courseIds = [...new Set(allEnrolments.map((e) => e.courseId))];
      // The repository leaves out deleted courses, so their enrolments are dropped too (LF35).
      const courses = courseIds.length ? await m.getRepository(Course).find({ where: { id: In(courseIds) } }) : [];
      const byCourse = new Map(courses.map((c) => [c.id, c]));
      // OP210: an enrolment with a newer, not cancelled one of the same course is an earlier copy
      // (re-enrol): it leaves every Home list. Time, weekly lessons and quiz results still count it.
      const enrolments = allEnrolments.filter((e) => byCourse.has(e.courseId) && !isSuperseded(e, allEnrolments));

      const compact = (e: Enrolment) => this.compactCourse(byCourse.get(e.courseId));
      const now = Date.now();

      const continuing = enrolments
        .filter((e) => e.status === 'active' && e.lastAccessedAt)
        .sort((a, b) => (b.lastAccessedAt!.getTime()) - (a.lastAccessedAt!.getTime()))
        .slice(0, limits.continue);
      // LF80: "Up next" / "Pick up where you left off" name the lesson to resume, not simply
      // the last one opened (which may be done). Only for the few courses shown.
      const resumeId = new Map<string, string | null>();
      for (const e of continuing) {
        const ctx = await this.dripContext(m, e, byCourse.get(e.courseId)!);
        resumeId.set(e.id, this.drip.resumeLesson(ctx, e.currentLessonId)?.id ?? null);
      }
      const lessonTitleById = await this.lessonRefMap(m, [...resumeId.values()]);

      const continueLearning = continuing
        .map((e) => ({
          enrolment_id: e.id,
          course: compact(e),
          progress_percent: Number(e.progressPercent),
          // LF59: the real counts behind the percent (required lessons only).
          lessons_completed_count: e.lessonsCompletedCount, total_required_lessons: e.totalRequiredLessons,
          current_lesson: lessonTitleById.get(resumeId.get(e.id) ?? '') ?? null,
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
          // OP231: opened but no lesson done yet reads "Started", not "Not started".
          started_at: e.startedAt ? e.startedAt.toISOString() : null,
          days_until_due: Math.ceil((e.dueDate!.getTime() - now) / 86_400_000),
          is_overdue: e.dueDate!.getTime() < now,
        }));

      const notStartedAll = enrolments
        .filter((e) => !e.startedAt)
        .sort((a, b) => b.enrolledAt.getTime() - a.enrolledAt.getTime());
      const recentlyEnrolled = notStartedAll
        .slice(0, limits.recently_enrolled)
        .map((e) => ({ enrolment_id: e.id, course: compact(e), enrolled_at: e.enrolledAt.toISOString() }));
      // LF49: "Not started yet" on Home = the same courses, with their due date (recently_enrolled stays for older builds).
      // Only active ones: a cancelled or expired course the learner never opened is not "to start".
      const notStarted = notStartedAll
        .filter((e) => e.status === 'active')
        .slice(0, limits.recently_enrolled)
        .map((e) => ({
          enrolment_id: e.id, course: compact(e), enrolled_at: e.enrolledAt.toISOString(),
          due_date: e.dueDate ? e.dueDate.toISOString() : null,
        }));

      const completed = enrolments
        .filter((e) => e.status === 'completed')
        .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
        .slice(0, limits.completed)
        .map((e) => ({
          enrolment_id: e.id, course: compact(e),
          completed_at: e.completedAt ? e.completedAt.toISOString() : null,
          certificate_available: false,
        }));

      // LF21: real tracked lesson time (same source as the admin's "Time spent" on an
      // enrolment), over the courses My Courses lists (not cancelled). Only this user's rows.
      // OP183: a deleted lesson (alone or with its module) no longer counts, as for percent and drip.
      const [time] = await m.query(
        `SELECT COALESCE(SUM(lp.time_spent_seconds), 0)::int AS s
           FROM lesson_progress lp
           JOIN lessons l ON l.id = lp.lesson_id AND l.deleted_at IS NULL
           JOIN enrolments e ON e.id = lp.enrolment_id
           JOIN courses c ON c.id = e.course_id
          WHERE lp.user_id = $1 AND e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL`,
        [userId],
      );

      // ---- LF49 review (user 2026-11-14): charts and quiz results on Home ----
      // Lessons finished per week (Monday start) in the workspace time zone (OP224), the last 8 weeks including this one.
      const weekRows: { week_start: string; lessons: number }[] = await m.query(
        `WITH w0 AS (SELECT date_trunc('week', now() AT TIME ZONE $2::text) AS s),
              weeks AS (SELECT generate_series((SELECT s FROM w0) - interval '7 weeks', (SELECT s FROM w0), interval '1 week') AS wk),
              done AS (
                SELECT date_trunc('week', lp.completed_at AT TIME ZONE $2::text) AS wk, COUNT(*)::int AS n
                  FROM lesson_progress lp
                  JOIN lessons l ON l.id = lp.lesson_id AND l.deleted_at IS NULL -- OP183
                  JOIN enrolments e ON e.id = lp.enrolment_id
                  JOIN courses c ON c.id = e.course_id
                 WHERE lp.user_id = $1 AND e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL
                   AND lp.completed_at >= (((SELECT s FROM w0) - interval '7 weeks') AT TIME ZONE $2::text)
                 GROUP BY 1)
         SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start, COALESCE(d.n, 0)::int AS lessons
           FROM weeks w LEFT JOIN done d ON d.wk = w.wk ORDER BY w.wk`,
        [userId, await workspaceTimeZone(m)],
      );

      // Last 5 scored quiz attempts, newest first, and the average of the best score per quiz.
      const quizRows: { submitted_at: Date; score_percent: string; pass_mark_percent: number; passed: boolean | null; quiz_title: string | null;
        course_title: string; enrolment_id: string; lesson_id: string | null }[] = await m.query(
        `SELECT qa.submitted_at, qa.score_percent, qa.pass_mark_percent, qa.passed, l.title AS quiz_title, c.title AS course_title,
                qa.enrolment_id, q.lesson_id
           FROM quiz_attempts qa
           JOIN enrolments e ON e.id = qa.enrolment_id
           JOIN courses c ON c.id = e.course_id
           JOIN quizzes q ON q.id = qa.quiz_id
           LEFT JOIN lessons l ON l.id = q.lesson_id
          WHERE qa.user_id = $1 AND e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL
            AND l.deleted_at IS NULL -- OP183: not a quiz whose lesson was deleted
            AND qa.submitted_at IS NOT NULL AND qa.score_percent IS NOT NULL
          ORDER BY qa.submitted_at DESC
          LIMIT 5`,
        [userId],
      );
      const [best] = await m.query(
        `SELECT ROUND(AVG(lp.best_score_percent))::int AS avg, COUNT(*)::int AS n
           FROM lesson_progress lp
           JOIN lessons l ON l.id = lp.lesson_id AND l.deleted_at IS NULL -- OP183
           JOIN enrolments e ON e.id = lp.enrolment_id
           JOIN courses c ON c.id = e.course_id
          WHERE lp.user_id = $1 AND e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL
            AND lp.best_score_percent IS NOT NULL`,
        [userId],
      );

      // Overall progress over active courses (required lessons) and progress per active course.
      const active = enrolments.filter((e) => e.status === 'active');
      const lessonsDone = active.reduce((a, e) => a + (e.lessonsCompletedCount ?? 0), 0);
      const lessonsTotal = active.reduce((a, e) => a + (e.totalRequiredLessons ?? 0), 0);
      const courseProgress = active
        .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity) || Number(b.progressPercent) - Number(a.progressPercent))
        .slice(0, 6)
        .map((e) => ({
          enrolment_id: e.id, title: byCourse.get(e.courseId)!.title, progress_percent: Number(e.progressPercent),
          due_date: e.dueDate ? e.dueDate.toISOString() : null, is_overdue: !!e.dueDate && e.dueDate.getTime() < now,
        }));

      return {
        continue_learning: continueLearning, due_soon: dueSoon, recently_enrolled: recentlyEnrolled, not_started: notStarted, completed,
        // OP210 (user 2026-12-05): the Completed tile still counts an earlier completion that the
        // lists hide after a re-enrol; every completed enrolment of a course that is not deleted.
        completed_total: allEnrolments.filter((e) => byCourse.has(e.courseId) && e.status === 'completed').length,
        time_spent_seconds: Number(time?.s ?? 0),
        weekly_lessons: weekRows.map((r) => ({ week_start: r.week_start, lessons: Number(r.lessons) })),
        quiz_results: {
          recent: quizRows.map((r) => ({
            quiz_title: r.quiz_title ?? 'Quiz', course_title: r.course_title,
            score_percent: Math.round(Number(r.score_percent)),
            passed: r.passed ?? Number(r.score_percent) >= Number(r.pass_mark_percent), // the grader's own verdict first
            submitted_at: new Date(r.submitted_at).toISOString(), enrolment_id: r.enrolment_id, lesson_id: r.lesson_id,
          })),
          average_best_percent: best?.n ? Number(best.avg) : null,
          quizzes_taken: Number(best?.n ?? 0),
        },
        progress: { lessons_done: lessonsDone, lessons_total: lessonsTotal, active_courses: active.length },
        course_progress: courseProgress,
      };
    });
  }

  async myCourses(userId: string, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
      const statuses = this.arr(q.status);
      const params: unknown[] = [userId];
      // LF35: a deleted course is gone for its learners (it comes back if it is ever restored).
      let where = `e.user_id = $1 AND c.deleted_at IS NULL AND ${NOT_SUPERSEDED_SQL} AND NOT ${TAKEN_BACK_SQL}`; // OP210, SW67
      if (statuses.length) { params.push(statuses); where += ` AND e.status = ANY($${params.length})`; }
      else where += ` AND e.status <> 'cancelled'`;
      // SW69: the learner app's "In progress": opened or with progress, as its label says ("Not started" is neither).
      if (q.started === 'true') where += ` AND (e.progress_percent > 0 OR e.started_at IS NOT NULL)`;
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
      const lengths = await mediaLengths(m, [...ctx.byModule.values()].flat().map((l) => l.id));
      // OP191: the course page's category line, the same as the library cards (null: no category).
      const [cat] = course.categoryId
        ? ((await m.query(`SELECT id, name FROM course_categories WHERE id = $1`, [course.categoryId])) as { id: string; name: string }[])
        : [];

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
            // SEC69: on a closed enrolment the course setting decides first; else the drip rules.
            const lock = this.accessEnded(enrolment, course, p) ?? this.drip.evaluate(ctx, l);
            return {
              id: l.id, title: l.title, content_type: l.contentType, is_required: l.isRequired, position: j + 1,
              duration_estimate_minutes: l.estimatedDurationMinutes, description: l.description,
              media_duration_seconds: lengths.get(l.id) ?? null, // LF28: real clip length (video/audio)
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
          // OP225: a completed course says "Completed on time" or "Completed late", not a countdown.
          completed_at: enrolment.completedAt ? enrolment.completedAt.toISOString() : null,
          due_date: enrolment.dueDate ? enrolment.dueDate.toISOString() : null,
          is_overdue: enrolment.isOverdue, progress_percent: Number(enrolment.progressPercent),
          current_lesson_id: enrolment.currentLessonId,
          // LF80: where "Resume lesson" goes (the last lesson opened while it is not done).
          resume_lesson_id: this.drip.resumeLesson(ctx, enrolment.currentLessonId)?.id ?? null,
        },
        course: {
          id: course.id, title: course.title, slug: course.slug, short_description: course.shortDescription,
          full_description_html: course.fullDescription, cover_image_url: this.coverUrl(course.coverImageStorageKey),
          // LF50: the square thumbnail for the small square tile on phones (cover when none).
          thumbnail_url: this.coverUrl(course.thumbnailStorageKey),
          duration_estimate_minutes: course.estimatedDurationMinutes, drip_mode: course.dripMode,
          completion_rule: 'all_required',
          validity_period_days: course.validityPeriodDays,
          closed_access: course.closedAccess, // SEC69: the learner app's "Access ended" wording
          category: cat ? { id: cat.id, name: cat.name } : null, // OP191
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
      const closed = this.isClosed(enrolment);
      const stored = closed ? await m.getRepository(LessonProgress).findOne({ where: { enrolmentId: enrolment.id, lessonId: lesson.id } }) : null;
      // SEC69: on a closed enrolment the course setting decides first (no content is sent); else the drip rules.
      const lock = (closed && this.accessEnded(enrolment, course, stored)) || this.drip.evaluate(ctx, lesson);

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

      // lazy-create lesson_progress, bump enrolment last_accessed + current_lesson. SEC69: never on a
      // cancelled or expired enrolment (read-only); its stored progress, or "not started", is shown.
      // SEC93 (L14): also nothing written once a completed course is past its end date (the hourly job closes it).
      const readOnly = closed || this.pastValidity(enrolment);
      let lp = readOnly
        ? stored ?? (await m.getRepository(LessonProgress).findOne({ where: { enrolmentId: enrolment.id, lessonId: lesson.id } })) ?? m.getRepository(LessonProgress).create({ enrolmentId: enrolment.id, lessonId: lesson.id, userId, courseId: lesson.courseId, status: 'not_started' })
        : await this.touchProgress(m, enrolment, lesson, userId);
      // OP164 to OP166: the Completion switch Off. Opening the (unlocked) lesson completes it, done here
      // on the server so it counts even if the learner closes the page at once. Never when read-only.
      let courseCompleted = false;
      if (!readOnly && lesson.completeOnOpen && lesson.contentType !== 'quiz' && lp.status !== 'completed') {
        lp.status = 'completed';
        lp.completedAt = new Date();
        lp.completionMethod = 'on_open';
        lp = await m.getRepository(LessonProgress).save(lp);
        // Progress, module and course completion, notices and the certificate, as Mark complete does.
        const { enrolment: updated } = await this.rollup.recompute(m, enrolment.id);
        courseCompleted = updated.status === 'completed';
      }
      const content = await this.lessonContent(m, lesson, userId, enrolment.id);
      const idx = ctx.flat.findIndex((l) => l.id === lesson.id);
      const progress: Record<string, unknown> = this.progressView(lesson.contentType, lp);
      if (lesson.contentType === 'image_gallery') {
        // OP180: the images this learner opened, as places in today's order, so a reload ticks only those.
        const images = ((content['gallery'] as { images?: Array<{ id: string }> } | undefined)?.images) ?? [];
        progress['seen'] = gallerySeenIndexes(lp.gallerySeenImageIds, images);
      }

      return {
        lesson: shell,
        content,
        progress,
        complete_on_open: lesson.completeOnOpen, // OP164: the learner app shows no "more to unlock"
        course_completed: courseCompleted, // OP164: this open finished the course
        navigation: {
          previous_lesson_id: idx > 0 ? ctx.flat[idx - 1].id : null,
          next_lesson_id: idx < ctx.flat.length - 1 ? ctx.flat[idx + 1].id : null,
        },
        locked: false,
      };
    });
  }

  // ---- §6 complete ----------------------------------------------------------

  async complete(enrolmentId: string, lessonId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true);
      // OP179: past the end date nothing is written (as for saving position, SEC93); the learner app
      // already says "This course is no longer active" for this code.
      if (this.pastValidity(enrolment))
        throw new ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
      if (!lesson) throw this.lessonNotFound();
      if (lesson.contentType === 'quiz')
        throw new UnprocessableEntityException({ error: { code: 'quiz_completion_via_attempt_only', message: 'Quiz lessons complete via a passing attempt.' } });

      const ctx = await this.dripContext(m, enrolment, course);
      const lock = this.drip.evaluate(ctx, lesson);
      if (lock.locked)
        throw new ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });

      const lpRepo = m.getRepository(LessonProgress);
      // OP226: one row, locked, so a second Mark complete at the same moment waits and sees it done.
      const lp = await lessonProgressRow(m, { enrolmentId, lessonId, userId, courseId: course.id });
      const alreadyComplete = lp.status === 'completed';
      if (!alreadyComplete) {
        const problem = await this.completionProblem(lesson, lp);
        if (problem) {
          const { message, details } = typeof problem === 'string' ? { message: problem, details: undefined } : problem;
          throw new UnprocessableEntityException({ error: { code: 'completion_rule_not_met', message, ...(details ? { details } : {}) } });
        }
      }
      const now = new Date();
      lp.firstAccessedAt = lp.firstAccessedAt ?? now;
      lp.lastAccessedAt = now;
      if (!alreadyComplete) {
        lp.status = 'completed';
        lp.completedAt = now;
        lp.completionMethod = 'engagement';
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
          certificate_will_be_available: course.issuesCertificate !== false, // OP175
        };
      }
      return base;
    });
  }

  // ---- §6 position ----------------------------------------------------------

  /** OP200: for video and audio, answers with what the server counted (mediaCount); otherwise {}. */
  async position(enrolmentId: string, lessonId: string, userId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true);
      if (this.pastValidity(enrolment)) return {}; // SEC93 (L14): no time or position written after the end date
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
      if (!lesson) throw this.lessonNotFound();
      const ctx = await this.dripContext(m, enrolment, course);
      if (this.drip.evaluate(ctx, lesson).locked)
        throw new ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });

      const lpRepo = m.getRepository(LessonProgress);
      // Locked: saves sent together (end of a video, then Mark Complete) must not
      // read the same row and write an older furthest point back over a newer one.
      // OP226: the row exists before it is locked, so a first visit is locked too.
      const lp = await lessonProgressRow(m, { enrolmentId, lessonId, userId, courseId: course.id });
      const now = new Date();
      const since = lp.progressSavedAt ?? lp.firstAccessedAt ?? now;
      // SEC80: "Time spent" grows by at most the real time since the last activity on this lesson
      // (opening it, or the last save), so many saves sent quickly cannot add more than really passed.
      const lastSeen = lp.lastAccessedAt ?? lp.firstAccessedAt ?? null;
      const realGap = lastSeen ? Math.max(0, Math.ceil((now.getTime() - lastSeen.getTime()) / 1000)) : 0;
      lp.firstAccessedAt = lp.firstAccessedAt ?? now;
      lp.lastAccessedAt = now;
      const delta = Math.max(0, safeNumber(body.time_spent_delta_seconds) ?? 0);
      lp.timeSpentSeconds = (lp.timeSpentSeconds ?? 0) + Math.round(Math.min(delta, MAX_SAVE_GAP_SECONDS, realGap));
      const atMost = (v: number, limit: number | null | undefined) => (limit ? Math.min(v, limit) : v);
      /** Furthest point so far, moved by what was reported, never past `limit`. */
      const furthest = (saved: number | null | undefined, reported: unknown, limit: number | null | undefined) =>
        Math.max(saved ?? 0, Math.round(atMost(safeNumber(reported) ?? 0, limit)));
      /**
       * Same for video and audio, and also no faster than real time allows (SEC40), and
       * only as far as the player says it played since the last save: time with the page
       * open, paused or idle, and jumps made by dragging, earn nothing (SEC64).
       * OP238: real time since the last save (at most a minute) fills a store at 2x, capped at
       * 120 s; what was played is taken from it and the rest stays for the next save. So in total
       * no more than 2x real time ever counts, and a save that arrives late, then one on time,
       * lose nothing. Every media save moves the clock on, so no time enters the store twice.
       */
      const played = Math.max(0, safeNumber(body.played_seconds) ?? 0);
      const gap = Math.min(Math.max(0, (now.getTime() - since.getTime()) / 1000), MAX_SAVE_GAP_SECONDS);
      let allowance = Math.min((lp.playAllowanceSeconds ?? 0) + gap * MAX_PLAY_SPEED, MAX_PLAY_ALLOWANCE_SECONDS);
      const watched = (saved: number | null | undefined, reported: unknown, length: number | null | undefined) => {
        // A limit of 0 is a real limit here (nothing played), not "no limit" as in atMost.
        const cap = Math.min((saved ?? 0) + Math.min(allowance, played), length || Infinity);
        const next = Math.max(saved ?? 0, Math.round(Math.min(safeNumber(reported) ?? 0, cap)));
        allowance = Math.max(0, allowance - (next - (saved ?? 0)));
        return next;
      };
      /** OP238: keep what is left in the store and restart the clock, on every media save. */
      const keepPlayClock = () => {
        lp.playAllowanceSeconds = allowance;
        lp.progressSavedAt = now;
      };
      const position = safeNumber(body.position_seconds);
      let reply: Record<string, unknown> = {};

      switch (lesson.contentType) {
        case 'video': {
          const v = await this.content.getVideo(lessonId);
          const length = v?.duration_seconds;
          if (position != null) lp.videoPositionSeconds = Math.round(atMost(position, length));
          lp.videoMaxSeenSeconds = watched(lp.videoMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds, length);
          keepPlayClock();
          reply = mediaCount(lp.videoMaxSeenSeconds, length, v?.min_watch_percent ?? 90);
          break;
        }
        case 'audio': {
          const a = await this.content.getAudio(lessonId);
          const length = a?.duration_seconds;
          if (position != null) lp.audioPositionSeconds = Math.round(atMost(position, length));
          lp.audioMaxSeenSeconds = watched(lp.audioMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds, length);
          keepPlayClock();
          reply = mediaCount(lp.audioMaxSeenSeconds, length, a?.min_listen_percent ?? 90);
          break;
        }
        case 'pdf': {
          const pages = (await this.content.getPdf(lessonId))?.page_count;
          const page = safeNumber(body.last_page);
          if (page != null) lp.pdfLastPage = Math.round(atMost(page, pages));
          lp.pdfMaxPageReached = furthest(lp.pdfMaxPageReached, body.max_page_reached ?? body.last_page, pages);
          break;
        }
        case 'image_gallery': {
          // OP180: each save is the image the learner opened; the server keeps those images by id.
          // A "max_seen" from the app is not trusted (a jump to the last image used to pass).
          const images: Array<{ id: string }> = (await this.content.getGallery(lessonId))?.images ?? [];
          const index = safeNumber(body.position);
          if (index != null && images.length) {
            const at = Math.round(Math.min(index, images.length - 1));
            lp.galleryPosition = at;
            const opened = images[at].id;
            const seen = lp.gallerySeenImageIds ?? [];
            if (!seen.includes(opened)) lp.gallerySeenImageIds = [...seen, opened];
            lp.galleryMaxSeen = Math.max(lp.galleryMaxSeen ?? 0, at);
          }
          break;
        }
        case 'youtube': {
          // OP182 (DEC-222 answer 2a): counted like video, in seconds really played, against the length
          // the admin's editor read; a percent from the browser (max_percent) is no longer trusted.
          const y = await this.content.getYoutube(lessonId);
          const length = y?.cached_duration_sec;
          lp.youtubeMaxSeenSeconds = watched(lp.youtubeMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds, length);
          keepPlayClock();
          if (length) lp.youtubeMaxPercent = Math.min(100, Math.round((lp.youtubeMaxSeenSeconds / length) * 100));
          reply = mediaCount(lp.youtubeMaxSeenSeconds, length, y?.min_watch_percent ?? 90);
          break;
        }
        case 'text':
          if (body.scrolled_to_bottom === true) lp.textScrolledToBottom = true;
          break;
        case 'external_link':
          // OP182 (DEC-222 answer 3a): the click is recorded only by the signed link through our
          // server (linkClick); "opened" or "confirmed" sent by the app is not trusted.
          break;
        default:
          throw new BadRequestException({ error: { code: 'validation_error', message: 'Position not supported for this content type.' } });
      }
      if (lp.status === 'not_started') lp.status = 'in_progress';
      await lpRepo.save(lp);
      await this.markVisited(m, enrolment, lessonId, now);
      return reply;
    });
  }

  // ---- OP182 link click -----------------------------------------------------

  /**
   * OP182 (DEC-222 answer 3a): the browser came through our server on its way to an External link
   * lesson's site. With a good signed link: records the click, completes the lesson when its
   * Completion switch is On (the same checks as Mark complete), and answers the site's address.
   * Otherwise nothing is written and the learner goes back to the lesson page (expired link, locked
   * lesson, course not active) or to My courses (a link that is not ours).
   */
  async linkClick(token: string): Promise<string> {
    const read = readLinkClick(token);
    if (!read || read.claims.s !== getTenantSchemaOrThrow()) return '/courses';
    const { e: enrolmentId, l: lessonId, u: userId } = read.claims;
    const lessonPage = `/courses/${enrolmentId}/lessons/${lessonId}`;
    if (read.expired) return lessonPage;
    return this.tenantDb.runInTenant(async (m) => {
      let owned: { enrolment: Enrolment; course: Course };
      try {
        owned = await this.ownedEnrolment(m, enrolmentId, userId, true);
      } catch (err) {
        return err instanceof ConflictException ? lessonPage : '/courses';
      }
      const { enrolment, course } = owned;
      const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
      if (!lesson || lesson.contentType !== 'external_link') return '/courses';
      const site = (await this.content.getExternalLink(lessonId))?.external_url;
      if (!site || this.pastValidity(enrolment)) return lessonPage;
      if (this.drip.evaluate(await this.dripContext(m, enrolment, course), lesson).locked) return lessonPage;

      const lpRepo = m.getRepository(LessonProgress);
      // OP226: the row exists before it is locked, so a first visit is locked too.
      const lp = await lessonProgressRow(m, { enrolmentId, lessonId, userId, courseId: course.id });
      const now = new Date();
      lp.firstAccessedAt = lp.firstAccessedAt ?? now;
      lp.lastAccessedAt = now;
      lp.externalLinkOpenedAt = now;
      lp.externalLinkVisited = true;
      const completesNow = lp.status !== 'completed' && !lesson.completeOnOpen;
      if (completesNow) {
        lp.status = 'completed';
        lp.completedAt = now;
        lp.completionMethod = 'engagement';
      } else if (lp.status === 'not_started') lp.status = 'in_progress';
      await lpRepo.save(lp);
      // Progress, module and course completion, notices and the certificate, as Mark complete does.
      if (completesNow) await this.rollup.recompute(m, enrolmentId);
      await this.markVisited(m, enrolment, lessonId, now);
      return site;
    });
  }

  // ---- §7A completion summary + certificate ---------------------------------

  async completionSummary(enrolmentId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true, true);
      if (enrolment.status !== 'completed')
        throw new ConflictException({ error: { code: 'not_completed', message: 'This enrolment is not completed.' } });

      const totalLessons = await m.getRepository(Lesson).count({ where: { courseId: course.id, isRequired: true } });
      // LF59: done = completed required lessons, the same lessons as the total (an optional one made it "5 of 4").
      const [{ n: completedLessons }] = await m.query(
        `SELECT COUNT(*)::int n FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id
          WHERE lp.enrolment_id = $1 AND lp.status = 'completed' AND l.is_required = true AND l.deleted_at IS NULL`,
        [enrolmentId],
      );
      const durationDays = enrolment.completedAt
        ? Math.max(1, Math.ceil((enrolment.completedAt.getTime() - enrolment.enrolledAt.getTime()) / 86_400_000))
        : 0;

      // OP155 (user 1a): there is no certificate quiz any more (it was never on a screen), so no
      // final quiz score. Kept as null so the learner completion page is unchanged.
      const finalQuiz = null;

      const certState = await this.certRequests.learnerState(m, enrolment.id);

      return {
        enrolment: {
          id: enrolment.id, course_id: course.id, course_title: course.title,
          enrolled_at: enrolment.enrolledAt.toISOString(),
          completed_at: enrolment.completedAt ? enrolment.completedAt.toISOString() : null,
          duration_days: durationDays,
        },
        stats: { lessons_completed: completedLessons, total_lessons: totalLessons, final_quiz: finalQuiz },
        certificate: {
          // LF6: none = this course gives no certificate; preparing = waiting or failed (no reason sent).
          state: certState,
          available: certState === 'issued',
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

  /**
   * What is still missing before this lesson can be completed, or null. The same rules
   * as the Mark Complete button (engagement.ts). A lesson with no content has no button.
   * OP200: video and audio also say about how much is left (details.remaining_seconds).
   */
  private async completionProblem(
    lesson: Lesson,
    lp: LessonProgress | null,
  ): Promise<string | { message: string; details?: { remaining_seconds: number } } | null> {
    if (lesson.completeOnOpen) return null; // OP164 to OP166: the Completion switch Off has no rule
    /** Video and audio: the save reply's own sums (mediaCount), so the two never disagree. */
    const media = (lead: string, noun: string, seen: number, length: number | null | undefined, required: number) => {
      if (mediaCount(seen, length, required).ready) return null;
      // No length known (Bunny did not answer): only that it was played can be checked.
      if (!length) return `${lead} This ${noun} needs a little more time before it can be marked complete.`;
      const remaining_seconds = remainingSeconds(seen, length, required);
      return { message: `${lead} ${aboutMore(remaining_seconds)}`, details: { remaining_seconds } };
    };
    switch (lesson.contentType) {
      case 'video': {
        const v = await this.videoWithLength(lesson.id);
        if (!v) return null;
        return media('Please keep watching.', 'video', lp?.videoMaxSeenSeconds ?? 0, v.duration_seconds, v.min_watch_percent ?? 90);
      }
      case 'audio': {
        const a = await this.content.getAudio(lesson.id);
        if (!a) return null;
        return media('Please keep listening.', 'audio', lp?.audioMaxSeenSeconds ?? 0, a.duration_seconds, a.min_listen_percent ?? 90);
      }
      case 'pdf': {
        const p = await this.content.getPdf(lesson.id);
        if (!p) return null;
        // Page 1 is on screen when the lesson opens, with no save needed.
        const required = pdfMinPages(p) ?? p.page_count ?? 1;
        // OP182 (user 2026-12-05): no time is measured; reaching the page is enough.
        return (lp?.pdfMaxPageReached ?? 1) >= required ? null : 'Please read up to the last required page first.';
      }
      case 'image_gallery': {
        const g = await this.content.getGallery(lesson.id);
        const images: Array<{ id: string }> = g?.images ?? [];
        if (!images.length) return null;
        // OP180: distinct images opened that are still in the gallery; the first is on screen at opening.
        const seen = gallerySeenIndexes(lp?.gallerySeenImageIds, images).length;
        const required = Math.min(g?.min_images_viewed ?? images.length, images.length);
        // OP182 (user 2026-12-05): no time is measured; the images opened are enough.
        return seen >= required ? null : 'Please view the remaining images first.';
      }
      case 'youtube': {
        const y = await this.content.getYoutube(lesson.id);
        if (!y) return null;
        // OP182: the same sums as video (mediaCount); no length known = it must have played (C-37).
        return media('Please keep watching.', 'video', lp?.youtubeMaxSeenSeconds ?? 0, y.cached_duration_sec, y.min_watch_percent ?? 90);
      }
      case 'text':
        // OP182 (user 2026-12-05): no time is measured; reaching the end is enough.
        return lp?.textScrolledToBottom ? null : 'Please read to the end of this lesson first.';
      case 'external_link':
        return lp?.externalLinkVisited ? null : 'Please open the link first.';
      default:
        return null;
    }
  }

  /** The video row, with its length filled from Bunny the first time it is needed. */
  private async videoWithLength(lessonId: string) {
    const v = await this.content.getVideo(lessonId);
    if (!v || v.duration_seconds || v.video_provider !== 'bunny' || !this.stream.configured) return v;
    try {
      const { length } = await this.stream.getStatus(this.stream.videoIdFromUrl(v.video_url || ''));
      if (length > 0) {
        await this.content.setVideoLength(lessonId, length);
        return { ...v, duration_seconds: Math.round(length) };
      }
    } catch (err) {
      // Bunny did not answer: the next lesson open or Mark complete tries again (OP31: logged).
      this.logger.warn(`Video length for lesson ${lessonId} not read from Bunny: ${(err as Error)?.message ?? err}`);
    }
    return v;
  }

  /** SEC69: a cancelled or expired enrolment is read-only. */
  /** SEC93 (L14): completed and past its end date, but the hourly expiry job has not run yet. */
  private pastValidity(enrolment: Enrolment): boolean {
    return isPastValidity(enrolment);
  }

  private isClosed(enrolment: Enrolment): boolean {
    return enrolment.status === 'cancelled' || enrolment.status === 'expired';
  }

  /**
   * SEC69: the lock for a lesson of a closed enrolment that the course's "After access ends"
   * setting does not open, or null when it may open (or the enrolment is not closed).
   */
  private accessEnded(enrolment: Enrolment, course: Course, progress?: LessonProgress | null): LockState | null {
    if (!this.isClosed(enrolment)) return null;
    const open = course.closedAccess === 'all' || (course.closedAccess !== 'none' && progress?.status === 'completed');
    return open
      ? null
      : { locked: true, lock_reason: 'access_ended', unlock_at: null, blocking_lesson: null, prerequisites: [], prerequisites_progress: { completed: 0, total: 0 } };
  }

  private async ownedEnrolment(m: EntityManager, enrolmentId: string, userId: string, requireActive: boolean, allowCompleted = true) {
    const enrolment = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
    if (!enrolment) throw this.notFound();
    if (enrolment.userId !== userId)
      throw new ForbiddenException({ error: { code: 'forbidden', message: 'Not your enrolment.' } });
    if (isTakenBack(enrolment)) throw this.notFound(); // SW67
    const course = await m.getRepository(Course).findOne({ where: { id: enrolment.courseId } });
    if (!course) throw this.notFound();
    if (requireActive && enrolment.status !== 'active') {
      if (!(allowCompleted && enrolment.status === 'completed'))
        throw new ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
    }
    // LF5 (DEC-106): a cancelled or expired course still opens read-only (the learner app's
    // "Access ended" screen); every progress change above requires an active enrolment.
    return { enrolment, course };
  }

  private dripContext(m: EntityManager, enrolment: Enrolment, course: Course) {
    return this.drip.contextFor(m, enrolment, course);
  }

  private async progressMap(m: EntityManager, enrolmentId: string) {
    const rows = await m.getRepository(LessonProgress).find({ where: { enrolmentId } });
    return new Map(rows.map((p) => [p.lessonId, p]));
  }

  private async touchProgress(m: EntityManager, enrolment: Enrolment, lesson: Lesson, userId: string): Promise<LessonProgress> {
    const repo = m.getRepository(LessonProgress);
    // OP226: created once even when the lesson is opened twice at the same moment.
    let lp = await lessonProgressRow(m, { enrolmentId: enrolment.id, lessonId: lesson.id, userId, courseId: lesson.courseId });
    const now = new Date();
    lp.firstAccessedAt = lp.firstAccessedAt ?? now;
    lp.lastAccessedAt = now;
    if (lp.status === 'not_started') lp.status = 'in_progress';
    lp = await repo.save(lp);
    await this.markVisited(m, enrolment, lesson.id, now);
    return lp;
  }

  /**
   * OP226: where the learner is in the course (last lesson, last visit, first start). Only these
   * three columns are written. Saving the whole enrolment read at the start of the request put
   * its old status and progress back over a completion written since: by this request's own
   * recompute (a link click on the last lesson) or by another request at the same moment.
   */
  private async markVisited(m: EntityManager, enrolment: Enrolment, lessonId: string, now: Date): Promise<void> {
    enrolment.currentLessonId = lessonId;
    enrolment.lastAccessedAt = now;
    enrolment.startedAt = enrolment.startedAt ?? now;
    await m
      .createQueryBuilder()
      .update(Enrolment)
      .set({ currentLessonId: lessonId, lastAccessedAt: now, startedAt: () => 'COALESCE(started_at, :now)' })
      .setParameter('now', now)
      .where('id = :id', { id: enrolment.id })
      .execute();
  }

  /** Title, type and module of these lessons, by id (for the Home cards). */
  private async lessonRefMap(m: EntityManager, lessonIds: Array<string | null>) {
    const ids = [...new Set(lessonIds.filter(Boolean) as string[])];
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
      thumbnail_url: this.coverUrl(c.thumbnailStorageKey), // LF50: square tiles on Home
      duration_estimate_minutes: c.estimatedDurationMinutes, lesson_count: c.lessonCount,
    };
  }

  private coverUrl(key: string | null): string | null {
    if (!key) return null;
    // A bare storage key is a /media/ file; a signed CDN link when the CDN is set up (SEC61).
    return servedMediaUrl(/^(https?:|data:|\/)/i.test(key) ? key : `/api/v1/media/${key}`);
  }

  private async lessonContent(m: EntityManager, lesson: Lesson, userId: string, enrolmentId: string): Promise<Record<string, unknown>> {
    const id = lesson.id;
    switch (lesson.contentType) {
      case 'video': {
        const v = await this.videoWithLength(id);
        if (!v) return { video: null };
        const vid = this.stream.videoIdFromUrl(v.video_url || '');
        const playback = v.video_provider === 'bunny' && this.stream.configured ? this.stream.signedEmbedUrl(vid) : v.video_url;
        return { video: { bunny_video_id: vid, playback_url: playback, duration_seconds: v.duration_seconds, thumbnail_url: null, min_watch_percent: v.min_watch_percent } };
      }
      case 'pdf': {
        const p = await this.content.getPdf(id);
        if (!p) return { pdf: null };
        // LF29: the admin's auto-complete setting reaches the learner.
        return { pdf: { storage_url: p.pdf_url, page_count: p.page_count, thumbnail_url: null, min_pages_read: pdfMinPages(p), auto_complete_on_last_page: p.auto_complete_on_last_page } };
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
        return { youtube: { video_id: y.youtube_video_id, min_watch_percent: y.min_watch_percent, duration_seconds: y.cached_duration_sec } };
      }
      case 'external_link': {
        const e = await this.content.getExternalLink(id);
        if (!e) return { external_link: null };
        // OP182: open_url is the signed address the button opens (linkClick), for this learner and lesson.
        const open_url = `/api/v1/learner/link/${signLinkClick({ s: getTenantSchemaOrThrow(), e: enrolmentId, l: id, u: userId })}`;
        return { external_link: { url: e.external_url, link_title: e.button_label, short_description: e.short_description, open_url } };
      }
      case 'quiz': {
        const q = await m.getRepository(Quiz).findOne({ where: { lessonId: id } });
        if (!q) return { quiz: null };
        const attempts = await m.query(
          // LF86: this enrolment's attempts only; a re-enrolment is a fresh quiz history.
          `SELECT passed, submitted_at FROM quiz_attempts WHERE quiz_id = $1 AND user_id = $2 AND enrolment_id = $3 AND status IN ('submitted','timed_out') ORDER BY submitted_at DESC`,
          [q.id, userId, enrolmentId],
        );
        // OP160: the Rules and guidelines box is built from every real setting, so send them all.
        const [stats] = await m.query(
          `SELECT count(*)::int AS n, coalesce(sum(points), 0)::int AS pts,
                  bool_or(partial_credit_enabled AND question_type = 'multiple_choice') AS partial
           FROM quiz_questions WHERE quiz_id = $1`,
          [q.id],
        );
        // OP160 (user 4a): during a cooldown the learner sees when they can try again.
        // OP160 (user 3a): extra attempts an admin gave raise the limit, and one given after the
        // last attempt lifts the cooldown.
        const grants = await loadQuizGrants(m, q.id, enrolmentId);
        const lastAt = attempts[0]?.submitted_at ? new Date(attempts[0].submitted_at) : null;
        const retryAt = cooldownEndsAt(q, lastAt, grants);
        return {
          quiz: {
            retry_at: retryAt ? retryAt.toISOString() : null,
            id: q.id, title: q.title, instructions: q.instructions, pass_mark_percent: q.passMarkPercent,
            max_attempts: attemptLimit(q, grants), cooldown_hours: q.cooldownHours, time_limit_minutes: q.timeLimitMinutes,
            questions_per_screen: q.questionsPerScreen,
            allow_retake_after_pass: q.allowRetakeAfterPass,
            show_correct_answers: q.showCorrectAnswers,
            show_explanations: q.showExplanations,
            randomise_question_order: q.randomiseQuestionOrder,
            randomise_option_order: q.randomiseOptionOrder,
            question_count: stats.n,
            total_points: stats.pts,
            has_partial_credit: !!stats.partial,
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
        return { ...base, max_percent: lp.youtubeMaxPercent ?? 0, max_seen_seconds: lp.youtubeMaxSeenSeconds ?? 0 };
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
