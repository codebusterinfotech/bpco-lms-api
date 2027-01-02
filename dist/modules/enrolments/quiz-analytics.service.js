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
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizAnalyticsService = void 0;
const common_1 = require("@nestjs/common");
const workspace_time_zone_1 = require("../../common/workspace-time-zone");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const course_entity_1 = require("../../entities/tenant/course.entity");
const email_crypto_1 = require("../../common/crypto/email-crypto");
let QuizAnalyticsService = class QuizAnalyticsService {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async courseAnalytics(courseId, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertCourseVisible(m, courseId, actor);
            const quizzes = await m.query(`SELECT q.id AS quiz_id, q.lesson_id, l.title AS lesson_title, q.question_count, q.total_points,
                q.cached_stats_last_recomputed_at
         FROM quizzes q LEFT JOIN lessons l ON l.id = q.lesson_id
         WHERE q.course_id = $1 ORDER BY l.sort_order NULLS LAST`, [courseId]);
            const data = [];
            for (const q of quizzes) {
                const stats = (await m.query(`SELECT COUNT(*)::int AS attempts, AVG(score_percent)::float AS avg_score,
                  (COUNT(*) FILTER (WHERE passed))::float / NULLIF(COUNT(*),0) * 100 AS pass_rate
           FROM quiz_attempts WHERE quiz_id = $1 AND status IN ('submitted','timed_out')`, [q.quiz_id]))[0];
                const missed = await this.mostMissedQuestion(m, String(q.quiz_id));
                data.push({
                    quiz_id: q.quiz_id,
                    lesson_id: q.lesson_id,
                    lesson_title: q.lesson_title,
                    question_count: q.question_count,
                    total_points: q.total_points,
                    attempt_count: stats.attempts,
                    avg_score_percent: stats.avg_score != null ? Math.round(stats.avg_score * 10) / 10 : null,
                    pass_rate_percent: stats.pass_rate != null ? Math.round(stats.pass_rate * 10) / 10 : null,
                    most_missed_question: missed,
                    cached_stats_last_recomputed_at: q.cached_stats_last_recomputed_at
                        ? new Date(q.cached_stats_last_recomputed_at).toISOString() : null,
                });
            }
            return { data };
        });
    }
    async quizAttempts(quizId, q, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const courseId = await this.quizCourse(m, quizId);
            await this.assertCourseVisible(m, courseId, actor);
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
            const params = [quizId];
            let where = `qa.quiz_id = $1 AND qa.status IN ('submitted','timed_out')`;
            if (q.passed === 'true')
                where += ` AND qa.passed = true`;
            if (q.passed === 'false')
                where += ` AND qa.passed = false`;
            if (q.user_id) {
                params.push(q.user_id);
                where += ` AND qa.user_id = $${params.length}`;
            }
            if (q.from) {
                params.push(q.from);
                where += ` AND qa.submitted_at >= $${params.length}`;
            }
            if (q.to) {
                params.push(q.to);
                where += ` AND qa.submitted_at <= $${params.length}`;
            }
            const sortMap = { submitted_at: 'qa.submitted_at', score_percent: 'qa.score_percent', time_spent_seconds: 'qa.time_spent_seconds' };
            const sortCol = sortMap[String(q.sort_by)] ?? 'qa.submitted_at';
            const dir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
            const total = Number((await m.query(`SELECT COUNT(*)::int c FROM quiz_attempts qa WHERE ${where}`, params))[0].c);
            params.push(pageSize);
            params.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT qa.*, u.name AS u_name, u.email_enc AS u_email_enc
         FROM quiz_attempts qa JOIN users u ON u.id = qa.user_id
         WHERE ${where} ORDER BY ${sortCol} ${dir} NULLS LAST LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            return {
                data: rows.map((a) => ({
                    id: a.id,
                    user: { id: a.user_id, name: a.u_name, email: (0, email_crypto_1.decryptEmailSafe)(a.u_email_enc) },
                    attempt_number: a.attempt_number, status: a.status,
                    started_at: a.started_at ? new Date(a.started_at).toISOString() : null,
                    submitted_at: a.submitted_at ? new Date(a.submitted_at).toISOString() : null,
                    time_spent_seconds: a.time_spent_seconds,
                    score_percent: a.score_percent != null ? Number(a.score_percent) : null,
                    passed: a.passed, earned_points: Number(a.earned_points), total_points: a.total_points,
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
            };
        });
    }
    async attemptDetail(attemptId, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const attempt = (await m.query(`SELECT qa.*, q.title AS quiz_title, u.name AS u_name FROM quiz_attempts qa
         JOIN quizzes q ON q.id = qa.quiz_id JOIN users u ON u.id = qa.user_id WHERE qa.id = $1`, [attemptId]))[0];
            if (!attempt)
                throw this.notFound();
            const courseId = await this.quizCourse(m, String(attempt.quiz_id));
            await this.assertCourseVisible(m, courseId, actor);
            const answers = await m.query(`SELECT q.id AS question_id, q.question_text, q.question_type, q.explanation, q.points,
                aa.selected_option_ids, aa.is_correct, aa.points_earned
         FROM quiz_questions q
         LEFT JOIN quiz_attempt_answers aa ON aa.question_id = q.id AND aa.attempt_id = $1
         WHERE q.quiz_id = $2 ORDER BY q.sort_order ASC`, [attemptId, attempt.quiz_id]);
            const correctByQ = new Map();
            for (const row of await m.query(`SELECT question_id, array_agg(id) AS ids FROM quiz_question_options
         WHERE is_correct = true AND question_id IN (SELECT id FROM quiz_questions WHERE quiz_id = $1) GROUP BY question_id`, [attempt.quiz_id]))
                correctByQ.set(row.question_id, row.ids);
            const optsByQ = new Map();
            for (const o of await m.query(`SELECT o.question_id, o.id, o.option_text, o.is_correct
         FROM quiz_question_options o
         WHERE o.question_id IN (SELECT id FROM quiz_questions WHERE quiz_id = $1)
         ORDER BY o.sort_order ASC`, [attempt.quiz_id])) {
                const arr = optsByQ.get(o.question_id) ?? [];
                arr.push({ id: o.id, option_text: o.option_text, is_correct: o.is_correct });
                optsByQ.set(o.question_id, arr);
            }
            return {
                attempt: {
                    id: attempt.id,
                    quiz: { id: attempt.quiz_id, title: attempt.quiz_title },
                    user: { id: attempt.user_id, name: attempt.u_name },
                    attempt_number: attempt.attempt_number, status: attempt.status,
                    started_at: attempt.started_at ? new Date(attempt.started_at).toISOString() : null,
                    submitted_at: attempt.submitted_at ? new Date(attempt.submitted_at).toISOString() : null,
                    time_spent_seconds: attempt.time_spent_seconds,
                    score_percent: attempt.score_percent != null ? Number(attempt.score_percent) : null,
                    passed: attempt.passed, pass_mark_percent: attempt.pass_mark_percent,
                    earned_points: Number(attempt.earned_points), total_points: attempt.total_points,
                },
                answers: answers.map((a) => {
                    const selected = a.selected_option_ids ?? [];
                    const opts = optsByQ.get(String(a.question_id)) ?? [];
                    return {
                        question_id: a.question_id, question_text: a.question_text, question_type: a.question_type,
                        selected_option_ids: selected,
                        correct_option_ids: correctByQ.get(String(a.question_id)) ?? [],
                        options: opts.map((o) => ({
                            id: o.id, option_text: o.option_text, is_correct: o.is_correct, selected: selected.includes(o.id),
                        })),
                        is_correct: a.is_correct ?? false,
                        points_earned: a.points_earned != null ? Number(a.points_earned) : 0,
                        points_possible: a.points, explanation: a.explanation,
                    };
                }),
            };
        });
    }
    async mostMissedQuestion(m, quizId) {
        const row = (await m.query(`SELECT q.id, q.question_text,
              (COUNT(*) FILTER (WHERE aa.is_correct = false))::float / NULLIF(COUNT(aa.id),0) * 100 AS incorrect_rate
       FROM quiz_questions q
       JOIN quiz_attempt_answers aa ON aa.question_id = q.id
       JOIN quiz_attempts a ON a.id = aa.attempt_id AND a.status IN ('submitted','timed_out')
       WHERE q.quiz_id = $1
       GROUP BY q.id, q.question_text
       HAVING COUNT(aa.id) > 0
       ORDER BY incorrect_rate DESC NULLS LAST LIMIT 1`, [quizId]))[0];
        if (!row)
            return null;
        return {
            id: row.id,
            question_text: row.question_text,
            incorrect_rate_percent: row.incorrect_rate != null ? Math.round(row.incorrect_rate * 10) / 10 : 0,
        };
    }
    async quizCourse(m, quizId) {
        const rows = await m.query(`SELECT course_id FROM quizzes WHERE id = $1`, [quizId]);
        if (!rows.length)
            throw this.notFound();
        return rows[0].course_id;
    }
    async progressAnalytics(courseId, range, actor) {
        const unitFor = { '7': 'day', '30': 'day', '90': 'week', all: 'month' };
        const unit = unitFor[range];
        if (!unit) {
            throw new common_1.BadRequestException({
                error: { code: 'invalid_range', message: 'Range must be 7, 30, 90 or all.' },
            });
        }
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertCourseVisible(m, courseId, actor);
            const startSql = range === '7' || range === '30'
                ? `date_trunc('day', (SELECT n FROM ist_now)) - interval '${Number(range) - 1} days'`
                : range === '90'
                    ? `date_trunc('week', (SELECT n FROM ist_now) - interval '89 days')`
                    : `date_trunc('month', LEAST(now(),
                 (SELECT MIN(enrolled_at) FROM enrolments WHERE course_id = $1),
                 (SELECT created_at FROM courses WHERE id = $1)) AT TIME ZONE $2::text)`;
            const trend = await m.query(`WITH ist_now AS (SELECT now() AT TIME ZONE $2::text AS n),
              p AS (SELECT ${startSql} AS start_ist),
              buckets AS (
                SELECT generate_series((SELECT start_ist FROM p), date_trunc('${unit}', (SELECT n FROM ist_now)), interval '1 ${unit}') AS s
              ),
              enrolled AS (
                SELECT date_trunc('${unit}', enrolled_at AT TIME ZONE $2::text) AS s, COUNT(*)::int AS c
                FROM enrolments
                WHERE course_id = $1 AND enrolled_at AT TIME ZONE $2::text >= (SELECT start_ist FROM p)
                GROUP BY 1
              ),
              completed AS (
                SELECT date_trunc('${unit}', completed_at AT TIME ZONE $2::text) AS s, COUNT(*)::int AS c
                FROM enrolments
                WHERE course_id = $1 AND completed_at IS NOT NULL
                  AND completed_at AT TIME ZONE $2::text >= (SELECT start_ist FROM p)
                GROUP BY 1
              )
         SELECT to_char(b.s, 'YYYY-MM-DD') AS bucket_start,
                COALESCE(e.c, 0)::int AS enrolled, COALESCE(c.c, 0)::int AS completed
         FROM buckets b LEFT JOIN enrolled e ON e.s = b.s LEFT JOIN completed c ON c.s = b.s
         ORDER BY b.s`, [courseId, await (0, workspace_time_zone_1.workspaceTimeZone)(m)]);
            const [mix] = await m.query(`SELECT COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'active' AND NOT is_overdue AND started_at IS NOT NULL)::int AS in_progress,
                COUNT(*) FILTER (WHERE status = 'active' AND NOT is_overdue AND started_at IS NULL)::int AS not_started,
                COUNT(*) FILTER (WHERE status = 'active' AND is_overdue)::int AS overdue,
                COUNT(*) FILTER (WHERE status IN ('expired', 'cancelled'))::int AS ended
         FROM enrolments WHERE course_id = $1`, [courseId]);
            return {
                range,
                granularity: unit,
                trend: trend.map((r) => ({
                    bucket_start: r.bucket_start,
                    enrolled: Number(r.enrolled),
                    completed: Number(r.completed),
                })),
                mix,
                generated_at: new Date().toISOString(),
            };
        });
    }
    async assertCourseVisible(m, courseId, actor) {
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
        if (!course)
            throw this.notFound();
        const roles = actor.roles ?? [];
        if (roles.includes('tenant_admin'))
            return;
        if (roles.includes('instructor')) {
            if (course.ownerId === actor.sub)
                return;
            const collab = await m.query(`SELECT 1 FROM course_collaborators WHERE course_id = $1 AND user_id = $2`, [courseId, actor.sub]);
            if (collab.length)
                return;
        }
        throw new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'You do not have access to this course.' } });
    }
    notFound() {
        return new common_1.NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
    }
};
exports.QuizAnalyticsService = QuizAnalyticsService;
exports.QuizAnalyticsService = QuizAnalyticsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], QuizAnalyticsService);
//# sourceMappingURL=quiz-analytics.service.js.map