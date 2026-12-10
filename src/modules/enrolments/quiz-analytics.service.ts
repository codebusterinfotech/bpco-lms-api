// src/modules/enrolments/quiz-analytics.service.ts
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { workspaceTimeZone } from '../../common/workspace-time-zone';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Course } from '../../entities/tenant/course.entity';
import { AccessTokenPayload } from '../auth/auth.constants';
import { decryptEmailSafe } from '../../common/crypto/email-crypto';

/**
 * Admin quiz analytics + attempt views (M4 §3). Aggregates are computed live
 * from quiz_attempts (per scope §8, values are maintained synchronously); the
 * cached_* columns on quizzes are no longer written (the superadmin recompute
 * route was removed in BP-6.4; nothing read them).
 */
@Injectable()
export class QuizAnalyticsService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async courseAnalytics(courseId: string, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertCourseVisible(m, courseId, actor);
      const quizzes = await m.query(
        `SELECT q.id AS quiz_id, q.lesson_id, l.title AS lesson_title, q.question_count, q.total_points,
                q.cached_stats_last_recomputed_at
         FROM quizzes q LEFT JOIN lessons l ON l.id = q.lesson_id
         WHERE q.course_id = $1 ORDER BY l.sort_order NULLS LAST`,
        [courseId],
      );
      const data = [];
      for (const q of quizzes as Record<string, unknown>[]) {
        const stats = (await m.query(
          `SELECT COUNT(*)::int AS attempts, AVG(score_percent)::float AS avg_score,
                  (COUNT(*) FILTER (WHERE passed))::float / NULLIF(COUNT(*),0) * 100 AS pass_rate
           FROM quiz_attempts WHERE quiz_id = $1 AND status IN ('submitted','timed_out')`,
          [q.quiz_id],
        ))[0];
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
            ? new Date(q.cached_stats_last_recomputed_at as string).toISOString() : null,
        });
      }
      return { data };
    });
  }

  async quizAttempts(quizId: string, q: Record<string, unknown>, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const courseId = await this.quizCourse(m, quizId);
      await this.assertCourseVisible(m, courseId, actor);

      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
      const params: unknown[] = [quizId];
      let where = `qa.quiz_id = $1 AND qa.status IN ('submitted','timed_out')`;
      if (q.passed === 'true') where += ` AND qa.passed = true`;
      if (q.passed === 'false') where += ` AND qa.passed = false`;
      if (q.user_id) { params.push(q.user_id); where += ` AND qa.user_id = $${params.length}`; }
      if (q.from) { params.push(q.from); where += ` AND qa.submitted_at >= $${params.length}`; }
      if (q.to) { params.push(q.to); where += ` AND qa.submitted_at <= $${params.length}`; }
      const sortMap: Record<string, string> = { submitted_at: 'qa.submitted_at', score_percent: 'qa.score_percent', time_spent_seconds: 'qa.time_spent_seconds' };
      const sortCol = sortMap[String(q.sort_by)] ?? 'qa.submitted_at';
      const dir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

      const total = Number((await m.query(`SELECT COUNT(*)::int c FROM quiz_attempts qa WHERE ${where}`, params))[0].c);
      params.push(pageSize); params.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT qa.*, u.name AS u_name, u.email_enc AS u_email_enc
         FROM quiz_attempts qa JOIN users u ON u.id = qa.user_id
         WHERE ${where} ORDER BY ${sortCol} ${dir} NULLS LAST LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        data: (rows as Record<string, unknown>[]).map((a) => ({
          id: a.id,
          user: { id: a.user_id, name: a.u_name, email: decryptEmailSafe(a.u_email_enc as string) },
          attempt_number: a.attempt_number, status: a.status,
          started_at: a.started_at ? new Date(a.started_at as string).toISOString() : null,
          submitted_at: a.submitted_at ? new Date(a.submitted_at as string).toISOString() : null,
          time_spent_seconds: a.time_spent_seconds,
          score_percent: a.score_percent != null ? Number(a.score_percent) : null,
          passed: a.passed, earned_points: Number(a.earned_points), total_points: a.total_points, // OP152: decimal column
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  async attemptDetail(attemptId: string, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const attempt = (await m.query(
        `SELECT qa.*, q.title AS quiz_title, u.name AS u_name FROM quiz_attempts qa
         JOIN quizzes q ON q.id = qa.quiz_id JOIN users u ON u.id = qa.user_id WHERE qa.id = $1`,
        [attemptId],
      ))[0];
      if (!attempt) throw this.notFound();
      const courseId = await this.quizCourse(m, String(attempt.quiz_id));
      // Admin or instructor on the course, even for their own attempt (SEC39).
      await this.assertCourseVisible(m, courseId, actor);

      const answers = await m.query(
        `SELECT q.id AS question_id, q.question_text, q.question_type, q.explanation, q.points,
                aa.selected_option_ids, aa.is_correct, aa.points_earned
         FROM quiz_questions q
         LEFT JOIN quiz_attempt_answers aa ON aa.question_id = q.id AND aa.attempt_id = $1
         WHERE q.quiz_id = $2 ORDER BY q.sort_order ASC`,
        [attemptId, attempt.quiz_id],
      );
      const correctByQ = new Map<string, string[]>();
      for (const row of await m.query(
        `SELECT question_id, array_agg(id) AS ids FROM quiz_question_options
         WHERE is_correct = true AND question_id IN (SELECT id FROM quiz_questions WHERE quiz_id = $1) GROUP BY question_id`,
        [attempt.quiz_id],
      )) correctByQ.set(row.question_id, row.ids);

      // Full option list per question (for the per-option review UI, mockup 09).
      const optsByQ = new Map<string, Array<{ id: string; option_text: string; is_correct: boolean }>>();
      for (const o of await m.query(
        `SELECT o.question_id, o.id, o.option_text, o.is_correct
         FROM quiz_question_options o
         WHERE o.question_id IN (SELECT id FROM quiz_questions WHERE quiz_id = $1)
         ORDER BY o.sort_order ASC`,
        [attempt.quiz_id],
      )) {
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
          earned_points: Number(attempt.earned_points), total_points: attempt.total_points, // OP152: decimal column
        },
        answers: (answers as Record<string, unknown>[]).map((a) => {
          const selected = (a.selected_option_ids as string[]) ?? [];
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

  // ---- helpers --------------------------------------------------------------

  private async mostMissedQuestion(m: EntityManager, quizId: string) {
    const row = (await m.query(
      `SELECT q.id, q.question_text,
              (COUNT(*) FILTER (WHERE aa.is_correct = false))::float / NULLIF(COUNT(aa.id),0) * 100 AS incorrect_rate
       FROM quiz_questions q
       JOIN quiz_attempt_answers aa ON aa.question_id = q.id
       JOIN quiz_attempts a ON a.id = aa.attempt_id AND a.status IN ('submitted','timed_out')
       WHERE q.quiz_id = $1
       GROUP BY q.id, q.question_text
       HAVING COUNT(aa.id) > 0
       ORDER BY incorrect_rate DESC NULLS LAST LIMIT 1`,
      [quizId],
    ))[0];
    if (!row) return null;
    return {
      id: row.id,
      question_text: row.question_text,
      incorrect_rate_percent: row.incorrect_rate != null ? Math.round(row.incorrect_rate * 10) / 10 : 0,
    };
  }

  private async quizCourse(m: EntityManager, quizId: string): Promise<string> {
    const rows = await m.query(`SELECT course_id FROM quizzes WHERE id = $1`, [quizId]);
    if (!rows.length) throw this.notFound();
    return rows[0].course_id;
  }

  /**
   * Course Analytics tab (LF16): enrolments and completions over the chosen range, in India time,
   * plus where every enrolment of the course stands today (each counted once).
   * 7 / 30 days: one point per day; 90 days: per week (Monday); all time: per month.
   */
  async progressAnalytics(courseId: string, range: string, actor: AccessTokenPayload) {
    const unitFor: Record<string, 'day' | 'week' | 'month'> = { '7': 'day', '30': 'day', '90': 'week', all: 'month' };
    const unit = unitFor[range];
    if (!unit) {
      throw new BadRequestException({
        error: { code: 'invalid_range', message: 'Range must be 7, 30, 90 or all.' },
      });
    }
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertCourseVisible(m, courseId, actor);
      const startSql =
        range === '7' || range === '30'
          ? `date_trunc('day', (SELECT n FROM ist_now)) - interval '${Number(range) - 1} days'`
          : range === '90'
            ? `date_trunc('week', (SELECT n FROM ist_now) - interval '89 days')`
            : `date_trunc('month', LEAST(now(),
                 (SELECT MIN(enrolled_at) FROM enrolments WHERE course_id = $1),
                 (SELECT created_at FROM courses WHERE id = $1)) AT TIME ZONE $2::text)`;
      const trend = await m.query(
        `WITH ist_now AS (SELECT now() AT TIME ZONE $2::text AS n),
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
         ORDER BY b.s`,
        [courseId, await workspaceTimeZone(m)],
      );
      const [mix] = await m.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'active' AND NOT is_overdue AND started_at IS NOT NULL)::int AS in_progress,
                COUNT(*) FILTER (WHERE status = 'active' AND NOT is_overdue AND started_at IS NULL)::int AS not_started,
                COUNT(*) FILTER (WHERE status = 'active' AND is_overdue)::int AS overdue,
                COUNT(*) FILTER (WHERE status IN ('expired', 'cancelled'))::int AS ended
         FROM enrolments WHERE course_id = $1`,
        [courseId],
      );
      return {
        range,
        granularity: unit,
        trend: trend.map((r: { bucket_start: string; enrolled: number; completed: number }) => ({
          bucket_start: r.bucket_start,
          enrolled: Number(r.enrolled),
          completed: Number(r.completed),
        })),
        mix,
        generated_at: new Date().toISOString(),
      };
    });
  }

  private async assertCourseVisible(m: EntityManager, courseId: string, actor: AccessTokenPayload) {
    const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
    if (!course) throw this.notFound();
    const roles = actor.roles ?? [];
    if (roles.includes('tenant_admin')) return;
    if (roles.includes('instructor')) {
      if (course.ownerId === actor.sub) return;
      const collab = await m.query(`SELECT 1 FROM course_collaborators WHERE course_id = $1 AND user_id = $2`, [courseId, actor.sub]);
      if (collab.length) return;
    }
    throw new ForbiddenException({ error: { code: 'forbidden', message: 'You do not have access to this course.' } });
  }

  private notFound() {
    return new NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
  }
}
