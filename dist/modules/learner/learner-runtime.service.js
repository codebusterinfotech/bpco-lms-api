"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var LearnerRuntimeService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.LearnerRuntimeService = void 0;
exports.mediaCount = mediaCount;
exports.remainingSeconds = remainingSeconds;
exports.aboutMore = aboutMore;
exports.gallerySeenIndexes = gallerySeenIndexes;
exports.isSuperseded = isSuperseded;
exports.pdfMinPages = pdfMinPages;
const common_1 = require("@nestjs/common");
const taken_back_1 = require("../enrolments/taken-back");
const workspace_time_zone_1 = require("../../common/workspace-time-zone");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const lesson_content_service_1 = require("../courses/services/lesson-content.service");
const bunny_stream_service_1 = require("../../common/services/bunny-stream.service");
const media_url_1 = require("../../common/media-url");
const enrolment_rollup_service_1 = require("../enrolments/enrolment-rollup.service");
const certificate_requests_service_1 = require("../certificates/certificate-requests.service");
const drip_service_1 = require("../enrolments/drip.service");
const enrolment_entity_1 = require("../../entities/tenant/enrolment.entity");
const course_entity_1 = require("../../entities/tenant/course.entity");
const lesson_entity_1 = require("../../entities/tenant/lesson.entity");
const lesson_progress_entity_1 = require("../../entities/tenant/lesson-progress.entity");
const lesson_progress_row_1 = require("./lesson-progress-row");
const quiz_entity_1 = require("../../entities/tenant/quiz.entity");
const media_length_1 = require("../courses/media-length");
const quiz_attempt_limits_1 = require("./quiz-attempt-limits");
const enrolment_state_1 = require("./enrolment-state");
const link_click_token_1 = require("./link-click-token");
const async_context_1 = require("../../common/context/async-context");
const MAX_PLAY_SPEED = 2;
const MAX_SAVE_GAP_SECONDS = 60;
const MAX_PLAY_ALLOWANCE_SECONDS = MAX_SAVE_GAP_SECONDS * MAX_PLAY_SPEED;
const PERCENT_ROUNDING = 1;
const MAX_INT = 2_000_000_000;
function mediaCount(counted, length, required) {
    if (!length)
        return { counted_seconds: counted, length_seconds: null, percent: null, required_percent: required, ready: counted > 0 };
    const percent = (counted / length) * 100;
    return { counted_seconds: counted, length_seconds: length, percent: Math.round(percent * 10) / 10, required_percent: required, ready: percent + PERCENT_ROUNDING >= required };
}
function remainingSeconds(counted, length, required) {
    return Math.max(1, Math.ceil((length * (required - PERCENT_ROUNDING)) / 100 - counted - 1e-9));
}
function aboutMore(seconds) {
    if (seconds < 90)
        return `About ${seconds} ${seconds === 1 ? 'second' : 'seconds'} more.`;
    return `About ${Math.ceil(seconds / 60)} minutes more.`;
}
function gallerySeenIndexes(seenIds, images) {
    const seen = new Set(seenIds ?? []);
    return images.flatMap((im, i) => (i === 0 || seen.has(im.id) ? [i] : []));
}
const safeNumber = (v) => {
    const n = Number(v);
    return v != null && Number.isFinite(n) && n >= 0 ? Math.min(n, MAX_INT) : null;
};
function isSuperseded(e, all) {
    return all.some((n) => n.id !== e.id && n.courseId === e.courseId && n.status !== 'cancelled' && n.enrolledAt.getTime() > e.enrolledAt.getTime());
}
const NOT_SUPERSEDED_SQL = `NOT EXISTS (SELECT 1 FROM enrolments n WHERE n.user_id = e.user_id AND n.course_id = e.course_id
  AND n.id <> e.id AND n.status <> 'cancelled' AND n.enrolled_at > e.enrolled_at)`;
function pdfMinPages(p) {
    if (p.min_pages_read == null)
        return null;
    return p.page_count != null && p.page_count > 0 ? Math.min(p.min_pages_read, p.page_count) : p.min_pages_read;
}
let LearnerRuntimeService = LearnerRuntimeService_1 = class LearnerRuntimeService {
    tenantDb;
    content;
    stream;
    rollup;
    drip;
    certRequests;
    logger = new common_1.Logger(LearnerRuntimeService_1.name);
    constructor(tenantDb, content, stream, rollup, drip, certRequests) {
        this.tenantDb = tenantDb;
        this.content = content;
        this.stream = stream;
        this.rollup = rollup;
        this.drip = drip;
        this.certRequests = certRequests;
    }
    async nav(userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const [t] = await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = current_schema()`);
            if (t && t.certificates_enabled === false)
                return { show_certificates: false };
            const [r] = await m.query(`SELECT EXISTS (SELECT 1 FROM certificates WHERE user_id = $1 AND is_revoked = false)
             OR EXISTS (SELECT 1 FROM enrolments e JOIN courses c ON c.id = e.course_id
                         WHERE e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL
                           AND c.issues_certificate = true) AS show`, [userId]);
            return { show_certificates: !!r?.show };
        });
    }
    async home(userId, limits) {
        return this.tenantDb.runInTenant(async (m) => {
            const allEnrolments = await m.getRepository(enrolment_entity_1.Enrolment).find({ where: { userId } });
            const courseIds = [...new Set(allEnrolments.map((e) => e.courseId))];
            const courses = courseIds.length ? await m.getRepository(course_entity_1.Course).find({ where: { id: (0, typeorm_1.In)(courseIds) } }) : [];
            const byCourse = new Map(courses.map((c) => [c.id, c]));
            const enrolments = allEnrolments.filter((e) => byCourse.has(e.courseId) && !isSuperseded(e, allEnrolments));
            const compact = (e) => this.compactCourse(byCourse.get(e.courseId));
            const now = Date.now();
            const continuing = enrolments
                .filter((e) => e.status === 'active' && e.lastAccessedAt)
                .sort((a, b) => (b.lastAccessedAt.getTime()) - (a.lastAccessedAt.getTime()))
                .slice(0, limits.continue);
            const resumeId = new Map();
            for (const e of continuing) {
                const ctx = await this.dripContext(m, e, byCourse.get(e.courseId));
                resumeId.set(e.id, this.drip.resumeLesson(ctx, e.currentLessonId)?.id ?? null);
            }
            const lessonTitleById = await this.lessonRefMap(m, [...resumeId.values()]);
            const continueLearning = continuing
                .map((e) => ({
                enrolment_id: e.id,
                course: compact(e),
                progress_percent: Number(e.progressPercent),
                lessons_completed_count: e.lessonsCompletedCount, total_required_lessons: e.totalRequiredLessons,
                current_lesson: lessonTitleById.get(resumeId.get(e.id) ?? '') ?? null,
                due_date: e.dueDate ? e.dueDate.toISOString() : null,
                last_accessed_at: e.lastAccessedAt.toISOString(),
            }));
            const dueSoon = enrolments
                .filter((e) => e.status === 'active' && e.dueDate && e.dueDate.getTime() < now + 30 * 86_400_000)
                .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
                .slice(0, limits.due_soon)
                .map((e) => ({
                enrolment_id: e.id,
                course: compact(e),
                progress_percent: Number(e.progressPercent),
                due_date: e.dueDate.toISOString(),
                started_at: e.startedAt ? e.startedAt.toISOString() : null,
                days_until_due: Math.ceil((e.dueDate.getTime() - now) / 86_400_000),
                is_overdue: e.dueDate.getTime() < now,
            }));
            const notStartedAll = enrolments
                .filter((e) => !e.startedAt)
                .sort((a, b) => b.enrolledAt.getTime() - a.enrolledAt.getTime());
            const recentlyEnrolled = notStartedAll
                .slice(0, limits.recently_enrolled)
                .map((e) => ({ enrolment_id: e.id, course: compact(e), enrolled_at: e.enrolledAt.toISOString() }));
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
            const [time] = await m.query(`SELECT COALESCE(SUM(lp.time_spent_seconds), 0)::int AS s
           FROM lesson_progress lp
           JOIN lessons l ON l.id = lp.lesson_id AND l.deleted_at IS NULL
           JOIN enrolments e ON e.id = lp.enrolment_id
           JOIN courses c ON c.id = e.course_id
          WHERE lp.user_id = $1 AND e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL`, [userId]);
            const weekRows = await m.query(`WITH w0 AS (SELECT date_trunc('week', now() AT TIME ZONE $2::text) AS s),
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
           FROM weeks w LEFT JOIN done d ON d.wk = w.wk ORDER BY w.wk`, [userId, await (0, workspace_time_zone_1.workspaceTimeZone)(m)]);
            const quizRows = await m.query(`SELECT qa.submitted_at, qa.score_percent, qa.pass_mark_percent, qa.passed, l.title AS quiz_title, c.title AS course_title,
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
          LIMIT 5`, [userId]);
            const [best] = await m.query(`SELECT ROUND(AVG(lp.best_score_percent))::int AS avg, COUNT(*)::int AS n
           FROM lesson_progress lp
           JOIN lessons l ON l.id = lp.lesson_id AND l.deleted_at IS NULL -- OP183
           JOIN enrolments e ON e.id = lp.enrolment_id
           JOIN courses c ON c.id = e.course_id
          WHERE lp.user_id = $1 AND e.user_id = $1 AND e.status <> 'cancelled' AND c.deleted_at IS NULL
            AND lp.best_score_percent IS NOT NULL`, [userId]);
            const active = enrolments.filter((e) => e.status === 'active');
            const lessonsDone = active.reduce((a, e) => a + (e.lessonsCompletedCount ?? 0), 0);
            const lessonsTotal = active.reduce((a, e) => a + (e.totalRequiredLessons ?? 0), 0);
            const courseProgress = active
                .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity) || Number(b.progressPercent) - Number(a.progressPercent))
                .slice(0, 6)
                .map((e) => ({
                enrolment_id: e.id, title: byCourse.get(e.courseId).title, progress_percent: Number(e.progressPercent),
                due_date: e.dueDate ? e.dueDate.toISOString() : null, is_overdue: !!e.dueDate && e.dueDate.getTime() < now,
            }));
            return {
                continue_learning: continueLearning, due_soon: dueSoon, recently_enrolled: recentlyEnrolled, not_started: notStarted, completed,
                completed_total: allEnrolments.filter((e) => byCourse.has(e.courseId) && e.status === 'completed').length,
                time_spent_seconds: Number(time?.s ?? 0),
                weekly_lessons: weekRows.map((r) => ({ week_start: r.week_start, lessons: Number(r.lessons) })),
                quiz_results: {
                    recent: quizRows.map((r) => ({
                        quiz_title: r.quiz_title ?? 'Quiz', course_title: r.course_title,
                        score_percent: Math.round(Number(r.score_percent)),
                        passed: r.passed ?? Number(r.score_percent) >= Number(r.pass_mark_percent),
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
    async myCourses(userId, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
            const statuses = this.arr(q.status);
            const params = [userId];
            let where = `e.user_id = $1 AND c.deleted_at IS NULL AND ${NOT_SUPERSEDED_SQL} AND NOT ${taken_back_1.TAKEN_BACK_SQL}`;
            if (statuses.length) {
                params.push(statuses);
                where += ` AND e.status = ANY($${params.length})`;
            }
            else
                where += ` AND e.status <> 'cancelled'`;
            if (q.started === 'true')
                where += ` AND (e.progress_percent > 0 OR e.started_at IS NOT NULL)`;
            if (q.is_overdue === 'true')
                where += ` AND e.is_overdue = true`;
            if (q.is_overdue === 'false')
                where += ` AND e.is_overdue = false`;
            if (q.search) {
                params.push(`%${q.search}%`);
                where += ` AND c.title ILIKE $${params.length}`;
            }
            const sortMap = {
                enrolled_at: 'e.enrolled_at', last_accessed_at: 'e.last_accessed_at', due_date: 'e.due_date',
                progress_percent: 'e.progress_percent', title: 'c.title',
            };
            const sortCol = sortMap[String(q.sort_by)] ?? 'e.last_accessed_at';
            const dir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
            const from = `FROM enrolments e JOIN courses c ON c.id = e.course_id LEFT JOIN course_categories cat ON cat.id = c.category_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int cnt ${from} WHERE ${where}`, params))[0].cnt);
            params.push(pageSize);
            params.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT e.*, c.title AS c_title, c.slug AS c_slug, c.cover_image_url AS c_cover, c.short_description AS c_short,
                c.estimated_duration_minutes AS c_duration, c.lesson_count AS c_lessons,
                cat.id AS cat_id, cat.name AS cat_name
         ${from} WHERE ${where} ORDER BY ${sortCol} ${dir} NULLS LAST LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            const iso = (v) => (v ? new Date(v).toISOString() : null);
            return {
                data: rows.map((r) => ({
                    enrolment_id: r.id,
                    course: {
                        id: r.course_id, title: r.c_title, slug: r.c_slug, cover_image_url: this.coverUrl(r.c_cover),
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
    async courseDetail(enrolmentId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, false);
            const ctx = await this.dripContext(m, enrolment, course);
            const mp = await m.query(`SELECT * FROM module_progress WHERE enrolment_id = $1`, [enrolmentId]);
            const mpByModule = new Map(mp.map((r) => [String(r.module_id), r]));
            const lpByLesson = await this.progressMap(m, enrolmentId);
            const lengths = await (0, media_length_1.mediaLengths)(m, [...ctx.byModule.values()].flat().map((l) => l.id));
            const [cat] = course.categoryId
                ? (await m.query(`SELECT id, name FROM course_categories WHERE id = $1`, [course.categoryId]))
                : [];
            const modules = ctx.modules.map((mod, i) => {
                const modLessons = ctx.byModule.get(mod.id) ?? [];
                const mpr = mpByModule.get(mod.id);
                return {
                    id: mod.id, title: mod.title, position: i + 1, description: mod.description,
                    status: mpr?.status ?? 'not_started',
                    lessons_completed: Number(mpr?.lessons_completed ?? 0),
                    total_required_lessons: Number(mpr?.total_required_lessons ?? modLessons.filter((l) => l.isRequired).length),
                    completed_at: mpr?.completed_at ? new Date(mpr.completed_at).toISOString() : null,
                    lessons: modLessons.map((l, j) => {
                        const p = lpByLesson.get(l.id);
                        const lock = this.accessEnded(enrolment, course, p) ?? this.drip.evaluate(ctx, l);
                        return {
                            id: l.id, title: l.title, content_type: l.contentType, is_required: l.isRequired, position: j + 1,
                            duration_estimate_minutes: l.estimatedDurationMinutes, description: l.description,
                            media_duration_seconds: lengths.get(l.id) ?? null,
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
                    completed_at: enrolment.completedAt ? enrolment.completedAt.toISOString() : null,
                    due_date: enrolment.dueDate ? enrolment.dueDate.toISOString() : null,
                    is_overdue: enrolment.isOverdue, progress_percent: Number(enrolment.progressPercent),
                    current_lesson_id: enrolment.currentLessonId,
                    resume_lesson_id: this.drip.resumeLesson(ctx, enrolment.currentLessonId)?.id ?? null,
                },
                course: {
                    id: course.id, title: course.title, slug: course.slug, short_description: course.shortDescription,
                    full_description_html: course.fullDescription, cover_image_url: this.coverUrl(course.coverImageStorageKey),
                    thumbnail_url: this.coverUrl(course.thumbnailStorageKey),
                    duration_estimate_minutes: course.estimatedDurationMinutes, drip_mode: course.dripMode,
                    completion_rule: 'all_required',
                    validity_period_days: course.validityPeriodDays,
                    closed_access: course.closedAccess,
                    category: cat ? { id: cat.id, name: cat.name } : null,
                },
                modules,
            };
        });
    }
    async lessonDetail(enrolmentId, lessonId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, false);
            const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
            if (!lesson)
                throw this.lessonNotFound();
            const ctx = await this.dripContext(m, enrolment, course);
            const mod = ctx.modules.find((x) => x.id === lesson.moduleId);
            const closed = this.isClosed(enrolment);
            const stored = closed ? await m.getRepository(lesson_progress_entity_1.LessonProgress).findOne({ where: { enrolmentId: enrolment.id, lessonId: lesson.id } }) : null;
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
            const readOnly = closed || this.pastValidity(enrolment);
            let lp = readOnly
                ? stored ?? (await m.getRepository(lesson_progress_entity_1.LessonProgress).findOne({ where: { enrolmentId: enrolment.id, lessonId: lesson.id } })) ?? m.getRepository(lesson_progress_entity_1.LessonProgress).create({ enrolmentId: enrolment.id, lessonId: lesson.id, userId, courseId: lesson.courseId, status: 'not_started' })
                : await this.touchProgress(m, enrolment, lesson, userId);
            let courseCompleted = false;
            if (!readOnly && lesson.completeOnOpen && lesson.contentType !== 'quiz' && lp.status !== 'completed') {
                lp.status = 'completed';
                lp.completedAt = new Date();
                lp.completionMethod = 'on_open';
                lp = await m.getRepository(lesson_progress_entity_1.LessonProgress).save(lp);
                const { enrolment: updated } = await this.rollup.recompute(m, enrolment.id);
                courseCompleted = updated.status === 'completed';
            }
            const content = await this.lessonContent(m, lesson, userId, enrolment.id);
            const idx = ctx.flat.findIndex((l) => l.id === lesson.id);
            const progress = this.progressView(lesson.contentType, lp);
            if (lesson.contentType === 'image_gallery') {
                const images = (content['gallery']?.images) ?? [];
                progress['seen'] = gallerySeenIndexes(lp.gallerySeenImageIds, images);
            }
            return {
                lesson: shell,
                content,
                progress,
                complete_on_open: lesson.completeOnOpen,
                course_completed: courseCompleted,
                navigation: {
                    previous_lesson_id: idx > 0 ? ctx.flat[idx - 1].id : null,
                    next_lesson_id: idx < ctx.flat.length - 1 ? ctx.flat[idx + 1].id : null,
                },
                locked: false,
            };
        });
    }
    async complete(enrolmentId, lessonId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true);
            if (this.pastValidity(enrolment))
                throw new common_1.ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
            const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
            if (!lesson)
                throw this.lessonNotFound();
            if (lesson.contentType === 'quiz')
                throw new common_1.UnprocessableEntityException({ error: { code: 'quiz_completion_via_attempt_only', message: 'Quiz lessons complete via a passing attempt.' } });
            const ctx = await this.dripContext(m, enrolment, course);
            const lock = this.drip.evaluate(ctx, lesson);
            if (lock.locked)
                throw new common_1.ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });
            const lpRepo = m.getRepository(lesson_progress_entity_1.LessonProgress);
            const lp = await (0, lesson_progress_row_1.lessonProgressRow)(m, { enrolmentId, lessonId, userId, courseId: course.id });
            const alreadyComplete = lp.status === 'completed';
            if (!alreadyComplete) {
                const problem = await this.completionProblem(lesson, lp);
                if (problem) {
                    const { message, details } = typeof problem === 'string' ? { message: problem, details: undefined } : problem;
                    throw new common_1.UnprocessableEntityException({ error: { code: 'completion_rule_not_met', message, ...(details ? { details } : {}) } });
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
                    certificate_will_be_available: course.issuesCertificate !== false,
                };
            }
            return base;
        });
    }
    async position(enrolmentId, lessonId, userId, body) {
        return this.tenantDb.runInTenant(async (m) => {
            const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true);
            if (this.pastValidity(enrolment))
                return {};
            const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
            if (!lesson)
                throw this.lessonNotFound();
            const ctx = await this.dripContext(m, enrolment, course);
            if (this.drip.evaluate(ctx, lesson).locked)
                throw new common_1.ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });
            const lpRepo = m.getRepository(lesson_progress_entity_1.LessonProgress);
            const lp = await (0, lesson_progress_row_1.lessonProgressRow)(m, { enrolmentId, lessonId, userId, courseId: course.id });
            const now = new Date();
            const since = lp.progressSavedAt ?? lp.firstAccessedAt ?? now;
            const lastSeen = lp.lastAccessedAt ?? lp.firstAccessedAt ?? null;
            const realGap = lastSeen ? Math.max(0, Math.ceil((now.getTime() - lastSeen.getTime()) / 1000)) : 0;
            lp.firstAccessedAt = lp.firstAccessedAt ?? now;
            lp.lastAccessedAt = now;
            const delta = Math.max(0, safeNumber(body.time_spent_delta_seconds) ?? 0);
            lp.timeSpentSeconds = (lp.timeSpentSeconds ?? 0) + Math.round(Math.min(delta, MAX_SAVE_GAP_SECONDS, realGap));
            const atMost = (v, limit) => (limit ? Math.min(v, limit) : v);
            const furthest = (saved, reported, limit) => Math.max(saved ?? 0, Math.round(atMost(safeNumber(reported) ?? 0, limit)));
            const played = Math.max(0, safeNumber(body.played_seconds) ?? 0);
            const gap = Math.min(Math.max(0, (now.getTime() - since.getTime()) / 1000), MAX_SAVE_GAP_SECONDS);
            let allowance = Math.min((lp.playAllowanceSeconds ?? 0) + gap * MAX_PLAY_SPEED, MAX_PLAY_ALLOWANCE_SECONDS);
            const watched = (saved, reported, length) => {
                const cap = Math.min((saved ?? 0) + Math.min(allowance, played), length || Infinity);
                const next = Math.max(saved ?? 0, Math.round(Math.min(safeNumber(reported) ?? 0, cap)));
                allowance = Math.max(0, allowance - (next - (saved ?? 0)));
                return next;
            };
            const keepPlayClock = () => {
                lp.playAllowanceSeconds = allowance;
                lp.progressSavedAt = now;
            };
            const position = safeNumber(body.position_seconds);
            let reply = {};
            switch (lesson.contentType) {
                case 'video': {
                    const v = await this.content.getVideo(lessonId);
                    const length = v?.duration_seconds;
                    if (position != null)
                        lp.videoPositionSeconds = Math.round(atMost(position, length));
                    lp.videoMaxSeenSeconds = watched(lp.videoMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds, length);
                    keepPlayClock();
                    reply = mediaCount(lp.videoMaxSeenSeconds, length, v?.min_watch_percent ?? 90);
                    break;
                }
                case 'audio': {
                    const a = await this.content.getAudio(lessonId);
                    const length = a?.duration_seconds;
                    if (position != null)
                        lp.audioPositionSeconds = Math.round(atMost(position, length));
                    lp.audioMaxSeenSeconds = watched(lp.audioMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds, length);
                    keepPlayClock();
                    reply = mediaCount(lp.audioMaxSeenSeconds, length, a?.min_listen_percent ?? 90);
                    break;
                }
                case 'pdf': {
                    const pages = (await this.content.getPdf(lessonId))?.page_count;
                    const page = safeNumber(body.last_page);
                    if (page != null)
                        lp.pdfLastPage = Math.round(atMost(page, pages));
                    lp.pdfMaxPageReached = furthest(lp.pdfMaxPageReached, body.max_page_reached ?? body.last_page, pages);
                    break;
                }
                case 'image_gallery': {
                    const images = (await this.content.getGallery(lessonId))?.images ?? [];
                    const index = safeNumber(body.position);
                    if (index != null && images.length) {
                        const at = Math.round(Math.min(index, images.length - 1));
                        lp.galleryPosition = at;
                        const opened = images[at].id;
                        const seen = lp.gallerySeenImageIds ?? [];
                        if (!seen.includes(opened))
                            lp.gallerySeenImageIds = [...seen, opened];
                        lp.galleryMaxSeen = Math.max(lp.galleryMaxSeen ?? 0, at);
                    }
                    break;
                }
                case 'youtube': {
                    const y = await this.content.getYoutube(lessonId);
                    const length = y?.cached_duration_sec;
                    lp.youtubeMaxSeenSeconds = watched(lp.youtubeMaxSeenSeconds, body.max_seen_seconds ?? body.position_seconds, length);
                    keepPlayClock();
                    if (length)
                        lp.youtubeMaxPercent = Math.min(100, Math.round((lp.youtubeMaxSeenSeconds / length) * 100));
                    reply = mediaCount(lp.youtubeMaxSeenSeconds, length, y?.min_watch_percent ?? 90);
                    break;
                }
                case 'text':
                    if (body.scrolled_to_bottom === true)
                        lp.textScrolledToBottom = true;
                    break;
                case 'external_link':
                    break;
                default:
                    throw new common_1.BadRequestException({ error: { code: 'validation_error', message: 'Position not supported for this content type.' } });
            }
            if (lp.status === 'not_started')
                lp.status = 'in_progress';
            await lpRepo.save(lp);
            await this.markVisited(m, enrolment, lessonId, now);
            return reply;
        });
    }
    async linkClick(token) {
        const read = (0, link_click_token_1.readLinkClick)(token);
        if (!read || read.claims.s !== (0, async_context_1.getTenantSchemaOrThrow)())
            return '/courses';
        const { e: enrolmentId, l: lessonId, u: userId } = read.claims;
        const lessonPage = `/courses/${enrolmentId}/lessons/${lessonId}`;
        if (read.expired)
            return lessonPage;
        return this.tenantDb.runInTenant(async (m) => {
            let owned;
            try {
                owned = await this.ownedEnrolment(m, enrolmentId, userId, true);
            }
            catch (err) {
                return err instanceof common_1.ConflictException ? lessonPage : '/courses';
            }
            const { enrolment, course } = owned;
            const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: lessonId, courseId: course.id } });
            if (!lesson || lesson.contentType !== 'external_link')
                return '/courses';
            const site = (await this.content.getExternalLink(lessonId))?.external_url;
            if (!site || this.pastValidity(enrolment))
                return lessonPage;
            if (this.drip.evaluate(await this.dripContext(m, enrolment, course), lesson).locked)
                return lessonPage;
            const lpRepo = m.getRepository(lesson_progress_entity_1.LessonProgress);
            const lp = await (0, lesson_progress_row_1.lessonProgressRow)(m, { enrolmentId, lessonId, userId, courseId: course.id });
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
            }
            else if (lp.status === 'not_started')
                lp.status = 'in_progress';
            await lpRepo.save(lp);
            if (completesNow)
                await this.rollup.recompute(m, enrolmentId);
            await this.markVisited(m, enrolment, lessonId, now);
            return site;
        });
    }
    async completionSummary(enrolmentId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const { enrolment, course } = await this.ownedEnrolment(m, enrolmentId, userId, true, true);
            if (enrolment.status !== 'completed')
                throw new common_1.ConflictException({ error: { code: 'not_completed', message: 'This enrolment is not completed.' } });
            const totalLessons = await m.getRepository(lesson_entity_1.Lesson).count({ where: { courseId: course.id, isRequired: true } });
            const [{ n: completedLessons }] = await m.query(`SELECT COUNT(*)::int n FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id
          WHERE lp.enrolment_id = $1 AND lp.status = 'completed' AND l.is_required = true AND l.deleted_at IS NULL`, [enrolmentId]);
            const durationDays = enrolment.completedAt
                ? Math.max(1, Math.ceil((enrolment.completedAt.getTime() - enrolment.enrolledAt.getTime()) / 86_400_000))
                : 0;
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
                    state: certState,
                    available: certState === 'issued',
                    generated_at: null,
                    download_url: null,
                    expires_at: null,
                },
            };
        });
    }
    certificate() {
        throw new common_1.NotImplementedException({
            error: { code: 'not_implemented', message: 'Certificate generation ships in M6.', details: { expected_release: '2026-Q4' } },
        });
    }
    async completionProblem(lesson, lp) {
        if (lesson.completeOnOpen)
            return null;
        const media = (lead, noun, seen, length, required) => {
            if (mediaCount(seen, length, required).ready)
                return null;
            if (!length)
                return `${lead} This ${noun} needs a little more time before it can be marked complete.`;
            const remaining_seconds = remainingSeconds(seen, length, required);
            return { message: `${lead} ${aboutMore(remaining_seconds)}`, details: { remaining_seconds } };
        };
        switch (lesson.contentType) {
            case 'video': {
                const v = await this.videoWithLength(lesson.id);
                if (!v)
                    return null;
                return media('Please keep watching.', 'video', lp?.videoMaxSeenSeconds ?? 0, v.duration_seconds, v.min_watch_percent ?? 90);
            }
            case 'audio': {
                const a = await this.content.getAudio(lesson.id);
                if (!a)
                    return null;
                return media('Please keep listening.', 'audio', lp?.audioMaxSeenSeconds ?? 0, a.duration_seconds, a.min_listen_percent ?? 90);
            }
            case 'pdf': {
                const p = await this.content.getPdf(lesson.id);
                if (!p)
                    return null;
                const required = pdfMinPages(p) ?? p.page_count ?? 1;
                return (lp?.pdfMaxPageReached ?? 1) >= required ? null : 'Please read up to the last required page first.';
            }
            case 'image_gallery': {
                const g = await this.content.getGallery(lesson.id);
                const images = g?.images ?? [];
                if (!images.length)
                    return null;
                const seen = gallerySeenIndexes(lp?.gallerySeenImageIds, images).length;
                const required = Math.min(g?.min_images_viewed ?? images.length, images.length);
                return seen >= required ? null : 'Please view the remaining images first.';
            }
            case 'youtube': {
                const y = await this.content.getYoutube(lesson.id);
                if (!y)
                    return null;
                return media('Please keep watching.', 'video', lp?.youtubeMaxSeenSeconds ?? 0, y.cached_duration_sec, y.min_watch_percent ?? 90);
            }
            case 'text':
                return lp?.textScrolledToBottom ? null : 'Please read to the end of this lesson first.';
            case 'external_link':
                return lp?.externalLinkVisited ? null : 'Please open the link first.';
            default:
                return null;
        }
    }
    async videoWithLength(lessonId) {
        const v = await this.content.getVideo(lessonId);
        if (!v || v.duration_seconds || v.video_provider !== 'bunny' || !this.stream.configured)
            return v;
        try {
            const { length } = await this.stream.getStatus(this.stream.videoIdFromUrl(v.video_url || ''));
            if (length > 0) {
                await this.content.setVideoLength(lessonId, length);
                return { ...v, duration_seconds: Math.round(length) };
            }
        }
        catch (err) {
            this.logger.warn(`Video length for lesson ${lessonId} not read from Bunny: ${err?.message ?? err}`);
        }
        return v;
    }
    pastValidity(enrolment) {
        return (0, enrolment_state_1.isPastValidity)(enrolment);
    }
    isClosed(enrolment) {
        return enrolment.status === 'cancelled' || enrolment.status === 'expired';
    }
    accessEnded(enrolment, course, progress) {
        if (!this.isClosed(enrolment))
            return null;
        const open = course.closedAccess === 'all' || (course.closedAccess !== 'none' && progress?.status === 'completed');
        return open
            ? null
            : { locked: true, lock_reason: 'access_ended', unlock_at: null, blocking_lesson: null, prerequisites: [], prerequisites_progress: { completed: 0, total: 0 } };
    }
    async ownedEnrolment(m, enrolmentId, userId, requireActive, allowCompleted = true) {
        const enrolment = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
        if (!enrolment)
            throw this.notFound();
        if (enrolment.userId !== userId)
            throw new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'Not your enrolment.' } });
        if ((0, taken_back_1.isTakenBack)(enrolment))
            throw this.notFound();
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: enrolment.courseId } });
        if (!course)
            throw this.notFound();
        if (requireActive && enrolment.status !== 'active') {
            if (!(allowCompleted && enrolment.status === 'completed'))
                throw new common_1.ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
        }
        return { enrolment, course };
    }
    dripContext(m, enrolment, course) {
        return this.drip.contextFor(m, enrolment, course);
    }
    async progressMap(m, enrolmentId) {
        const rows = await m.getRepository(lesson_progress_entity_1.LessonProgress).find({ where: { enrolmentId } });
        return new Map(rows.map((p) => [p.lessonId, p]));
    }
    async touchProgress(m, enrolment, lesson, userId) {
        const repo = m.getRepository(lesson_progress_entity_1.LessonProgress);
        let lp = await (0, lesson_progress_row_1.lessonProgressRow)(m, { enrolmentId: enrolment.id, lessonId: lesson.id, userId, courseId: lesson.courseId });
        const now = new Date();
        lp.firstAccessedAt = lp.firstAccessedAt ?? now;
        lp.lastAccessedAt = now;
        if (lp.status === 'not_started')
            lp.status = 'in_progress';
        lp = await repo.save(lp);
        await this.markVisited(m, enrolment, lesson.id, now);
        return lp;
    }
    async markVisited(m, enrolment, lessonId, now) {
        enrolment.currentLessonId = lessonId;
        enrolment.lastAccessedAt = now;
        enrolment.startedAt = enrolment.startedAt ?? now;
        await m
            .createQueryBuilder()
            .update(enrolment_entity_1.Enrolment)
            .set({ currentLessonId: lessonId, lastAccessedAt: now, startedAt: () => 'COALESCE(started_at, :now)' })
            .setParameter('now', now)
            .where('id = :id', { id: enrolment.id })
            .execute();
    }
    async lessonRefMap(m, lessonIds) {
        const ids = [...new Set(lessonIds.filter(Boolean))];
        if (!ids.length)
            return new Map();
        const rows = await m.query(`SELECT l.id, l.title, l.content_type, mo.title AS module_title
       FROM lessons l LEFT JOIN modules mo ON mo.id = l.module_id WHERE l.id = ANY($1)`, [ids]);
        return new Map(rows.map((r) => [
            String(r.id),
            { id: r.id, title: r.title, content_type: r.content_type, module_title: r.module_title },
        ]));
    }
    compactCourse(c) {
        if (!c)
            return null;
        return {
            id: c.id, title: c.title, slug: c.slug, cover_image_url: this.coverUrl(c.coverImageStorageKey),
            thumbnail_url: this.coverUrl(c.thumbnailStorageKey),
            duration_estimate_minutes: c.estimatedDurationMinutes, lesson_count: c.lessonCount,
        };
    }
    coverUrl(key) {
        if (!key)
            return null;
        return (0, media_url_1.servedMediaUrl)(/^(https?:|data:|\/)/i.test(key) ? key : `/api/v1/media/${key}`);
    }
    async lessonContent(m, lesson, userId, enrolmentId) {
        const id = lesson.id;
        switch (lesson.contentType) {
            case 'video': {
                const v = await this.videoWithLength(id);
                if (!v)
                    return { video: null };
                const vid = this.stream.videoIdFromUrl(v.video_url || '');
                const playback = v.video_provider === 'bunny' && this.stream.configured ? this.stream.signedEmbedUrl(vid) : v.video_url;
                return { video: { bunny_video_id: vid, playback_url: playback, duration_seconds: v.duration_seconds, thumbnail_url: null, min_watch_percent: v.min_watch_percent } };
            }
            case 'pdf': {
                const p = await this.content.getPdf(id);
                if (!p)
                    return { pdf: null };
                return { pdf: { storage_url: p.pdf_url, page_count: p.page_count, thumbnail_url: null, min_pages_read: pdfMinPages(p), auto_complete_on_last_page: p.auto_complete_on_last_page } };
            }
            case 'text': {
                const t = await this.content.getText(id);
                return { text: { content_html: t?.content_html ?? '' } };
            }
            case 'audio': {
                const a = await this.content.getAudio(id);
                if (!a)
                    return { audio: null };
                return { audio: { storage_url: a.audio_url, duration_seconds: a.duration_seconds, waveform_peaks: [], min_listen_percent: a.min_listen_percent, thumbnail_url: a.thumbnail_url } };
            }
            case 'image_gallery': {
                const g = await this.content.getGallery(id);
                return {
                    gallery: {
                        images: (g?.images ?? []).map((im, i) => ({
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
                if (!y)
                    return { youtube: null };
                return { youtube: { video_id: y.youtube_video_id, min_watch_percent: y.min_watch_percent, duration_seconds: y.cached_duration_sec } };
            }
            case 'external_link': {
                const e = await this.content.getExternalLink(id);
                if (!e)
                    return { external_link: null };
                const open_url = `/api/v1/learner/link/${(0, link_click_token_1.signLinkClick)({ s: (0, async_context_1.getTenantSchemaOrThrow)(), e: enrolmentId, l: id, u: userId })}`;
                return { external_link: { url: e.external_url, link_title: e.button_label, short_description: e.short_description, open_url } };
            }
            case 'quiz': {
                const q = await m.getRepository(quiz_entity_1.Quiz).findOne({ where: { lessonId: id } });
                if (!q)
                    return { quiz: null };
                const attempts = await m.query(`SELECT passed, submitted_at FROM quiz_attempts WHERE quiz_id = $1 AND user_id = $2 AND enrolment_id = $3 AND status IN ('submitted','timed_out') ORDER BY submitted_at DESC`, [q.id, userId, enrolmentId]);
                const [stats] = await m.query(`SELECT count(*)::int AS n, coalesce(sum(points), 0)::int AS pts,
                  bool_or(partial_credit_enabled AND question_type = 'multiple_choice') AS partial
           FROM quiz_questions WHERE quiz_id = $1`, [q.id]);
                const grants = await (0, quiz_attempt_limits_1.loadQuizGrants)(m, q.id, enrolmentId);
                const lastAt = attempts[0]?.submitted_at ? new Date(attempts[0].submitted_at) : null;
                const retryAt = (0, quiz_attempt_limits_1.cooldownEndsAt)(q, lastAt, grants);
                return {
                    quiz: {
                        retry_at: retryAt ? retryAt.toISOString() : null,
                        id: q.id, title: q.title, instructions: q.instructions, pass_mark_percent: q.passMarkPercent,
                        max_attempts: (0, quiz_attempt_limits_1.attemptLimit)(q, grants), cooldown_hours: q.cooldownHours, time_limit_minutes: q.timeLimitMinutes,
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
    progressView(type, lp) {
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
    arr(v) {
        if (v == null)
            return [];
        return Array.isArray(v) ? v : [String(v)];
    }
    notFound() {
        return new common_1.NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
    }
    lessonNotFound() {
        return new common_1.NotFoundException({ error: { code: 'not_found', message: 'Lesson not found in this course.' } });
    }
};
exports.LearnerRuntimeService = LearnerRuntimeService;
exports.LearnerRuntimeService = LearnerRuntimeService = LearnerRuntimeService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        lesson_content_service_1.LessonContentService,
        bunny_stream_service_1.BunnyStreamService,
        enrolment_rollup_service_1.EnrolmentRollupService,
        drip_service_1.DripService,
        certificate_requests_service_1.CertificateRequestsService])
], LearnerRuntimeService);
//# sourceMappingURL=learner-runtime.service.js.map