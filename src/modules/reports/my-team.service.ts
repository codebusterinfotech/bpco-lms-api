// src/modules/reports/my-team.service.ts
import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService } from './scope.service';
import { AdminEnrolmentsService } from '../enrolments/admin-enrolments.service';
import { decryptEmailSafe, nameOrEmailSearchSql } from '../../common/crypto/email-crypto';
import { servedMediaUrl } from '../../common/media-url';

@Injectable()
export class MyTeamService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly scopeSvc: ScopeService,
    private readonly enrolments: AdminEnrolmentsService,
  ) {}

  // ---- dashboard (§6) -------------------------------------------------------

  async dashboard(user: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
      const allIds = scope.resolvedUserIds ?? [];
      if (!allIds.length) return this.emptyDashboard();
      // OP157: the same team the roster shows by default (active people), so the team size and
      // every figure leave out deactivated people and pending invites.
      const ids = (await m.query(`SELECT id FROM users WHERE id = ANY($1::uuid[]) AND status = 'active'`, [allIds]))
        .map((r: { id: string }) => r.id) as string[];
      if (!ids.length) return this.emptyDashboard();

      const agg = (await m.query(
        `SELECT
           COUNT(DISTINCT e.user_id) FILTER (WHERE e.is_overdue)::int AS overdue_learners,
           COUNT(*) FILTER (WHERE e.due_date BETWEEN now() AND now() + interval '7 days' AND e.status='active')::int AS due_7,
           COUNT(*) FILTER (WHERE e.status='completed' AND e.completed_at >= now() - interval '14 days')::int AS recent_completed,
           AVG(e.progress_percent) FILTER (WHERE e.status='active') AS avg_progress
         FROM enrolments e WHERE e.user_id = ANY($1::uuid[])`,
        [ids],
      ))[0];

      const recentlyCompleted = await m.query(
        `SELECT e.user_id, u.name user_name, c.title course_title, e.completed_at
         FROM enrolments e JOIN users u ON u.id = e.user_id JOIN courses c ON c.id = e.course_id
         WHERE e.user_id = ANY($1::uuid[]) AND e.status='completed' AND e.completed_at >= now() - interval '14 days'
         ORDER BY e.completed_at DESC LIMIT 5`,
        [ids],
      );
      const overdueLearners = await m.query(
        `SELECT e.user_id, u.name user_name, c.title course_title,
                GREATEST(0, now()::date - e.due_date::date) AS days_overdue, e.progress_percent
         FROM enrolments e JOIN users u ON u.id = e.user_id JOIN courses c ON c.id = e.course_id
         WHERE e.user_id = ANY($1::uuid[]) AND e.is_overdue = true
         ORDER BY days_overdue DESC LIMIT 5`,
        [ids],
      );

      return {
        team_size: ids.length,
        avg_completion_percent: agg.avg_progress != null ? Math.round(Number(agg.avg_progress) * 10) / 10 : 0,
        overdue_learner_count: agg.overdue_learners,
        due_next_7_days_count: agg.due_7,
        recently_completed_14d_count: agg.recent_completed,
        recently_completed: recentlyCompleted.map((r: Record<string, unknown>) => ({
          user_id: r.user_id, user_name: r.user_name, course_title: r.course_title,
          completed_at: r.completed_at ? new Date(r.completed_at as string).toISOString() : null,
        })),
        overdue_learners: overdueLearners.map((r: Record<string, unknown>) => ({
          user_id: r.user_id, user_name: r.user_name, course_title: r.course_title,
          days_overdue: Number(r.days_overdue), progress_percent: r.progress_percent != null ? Number(r.progress_percent) : 0,
        })),
        scope: 'manager_team',
        computed_at: new Date().toISOString(),
      };
    });
  }

  private emptyDashboard() {
    return {
      team_size: 0, avg_completion_percent: 0, overdue_learner_count: 0, due_next_7_days_count: 0,
      recently_completed_14d_count: 0, recently_completed: [], overdue_learners: [],
      scope: 'manager_team', computed_at: new Date().toISOString(),
    };
  }

  // ---- team roster (§6) -----------------------------------------------------

  async roster(user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
      const ids = scope.resolvedUserIds ?? [];
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 50));
      if (!ids.length) return { data: [], pagination: { page, page_size: pageSize, total: 0, total_pages: 0 }, scope: 'manager_team' };

      const params: unknown[] = [ids];
      const where: string[] = [`u.id = ANY($1::uuid[])`];
      const status = String(q.status ?? 'active');
      if (status !== 'any') { params.push(status); where.push(`u.status = $${params.length}`); }
      if (q.search) where.push(nameOrEmailSearchSql('u', String(q.search), params));
      if (q.department_id) { params.push(q.department_id); where.push(`u.department_id = $${params.length}`); }
      if (q.has_overdue === 'true') where.push(`EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.is_overdue = true)`);
      if (q.progress_below != null) { params.push(Number(q.progress_below)); where.push(`EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.status='active' AND e.progress_percent < $${params.length})`); }
      // Progress-range bucket filter on the member's average active progress.
      const avgExpr = `(SELECT AVG(e.progress_percent) FROM enrolments e WHERE e.user_id=u.id AND e.status='active')`;
      if (q.progress_min != null) { params.push(Number(q.progress_min)); where.push(`COALESCE(${avgExpr}, 0) >= $${params.length}`); }
      if (q.progress_max != null) { params.push(Number(q.progress_max)); where.push(`COALESCE(${avgExpr}, 0) <= $${params.length}`); }
      const whereSql = where.join(' AND ');
      const from = `FROM users u LEFT JOIN departments d ON d.id = u.department_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
      params.push(pageSize); params.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT u.id user_id, u.name user_name, u.email_enc learner_email, u.designation, d.name department_name,
                (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.status='active')::int active_enrolments,
                (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.status='completed')::int completed_courses,
                (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.is_overdue=true)::int overdue_enrolments,
                (SELECT ROUND(AVG(e.progress_percent),1) FROM enrolments e WHERE e.user_id=u.id AND e.status='active') avg_progress_percent,
                (SELECT MAX(e.last_accessed_at) FROM enrolments e WHERE e.user_id=u.id) last_activity_at
         ${from} WHERE ${whereSql}
         ORDER BY (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.is_overdue=true) DESC,
                  COALESCE(${avgExpr}, 0) ASC, u.name ASC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        data: rows.map((r: Record<string, unknown>) => ({
          user_id: r.user_id, user_name: r.user_name, learner_email: decryptEmailSafe(r.learner_email as string), designation: r.designation, department_name: r.department_name,
          active_enrolments: r.active_enrolments, completed_courses: r.completed_courses, overdue_enrolments: r.overdue_enrolments,
          avg_progress_percent: r.avg_progress_percent != null ? Number(r.avg_progress_percent) : 0,
          last_activity_at: r.last_activity_at ? new Date(r.last_activity_at as string).toISOString() : null,
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
        scope: 'manager_team',
      };
    });
  }

  // ---- direct reports picker (§6) -------------------------------------------

  async directReports(user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
      const ids = scope.resolvedUserIds ?? [];
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 50));
      if (!ids.length) return { data: [], pagination: { page, page_size: pageSize, total: 0, total_pages: 0 }, scope: 'manager_team' };

      // WHERE params (shared by COUNT + SELECT).
      const whereParams: unknown[] = [ids];
      const where: string[] = [`u.id = ANY($1::uuid[])`, `u.status = 'active'`];
      if (q.search) where.push(nameOrEmailSearchSql('u', String(q.search), whereParams));
      const courseId = (q.course_id ?? q.exclude_enrolled_in_course_id) as string | undefined;
      // Hide already-enrolled (default when the flag or legacy exclude param is set) — needs courseId in WHERE.
      if (courseId && (q.hide_enrolled === 'true' || q.exclude_enrolled_in_course_id)) {
        whereParams.push(courseId);
        where.push(`NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.course_id = $${whereParams.length} AND e.status IN ('active','completed'))`);
      }
      const whereSql = where.join(' AND ');
      const total = Number((await m.query(`SELECT COUNT(*)::int c FROM users u WHERE ${whereSql}`, whereParams))[0].c);

      // SELECT params: WHERE params + optional status-subselect course + pagination.
      const selParams = [...whereParams];
      let statusSelect = `NULL::text enrolment_status`;
      if (courseId) {
        selParams.push(courseId);
        statusSelect = `(SELECT CASE WHEN e.status='completed' THEN 'completed' WHEN e.status='active' THEN 'enrolled' ELSE NULL END
                        FROM enrolments e WHERE e.user_id = u.id AND e.course_id = $${selParams.length}
                        AND e.status IN ('active','completed') ORDER BY e.status LIMIT 1) enrolment_status`;
      }
      selParams.push(pageSize); selParams.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT u.id user_id, u.name user_name, u.email_enc, u.designation, u.avatar_url,
                d.name department_name, ${statusSelect}
         FROM users u LEFT JOIN departments d ON d.id = u.department_id
         WHERE ${whereSql} ORDER BY u.name ASC LIMIT $${selParams.length - 1} OFFSET $${selParams.length}`,
        selParams,
      );
      return {
        // email_enc is ciphertext on the wire — decrypt it into the `email` field the UI expects.
        data: rows.map(({ email_enc, ...r }: Record<string, unknown>) => ({
          ...r,
          email: decryptEmailSafe(email_enc as string),
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
        scope: 'manager_team',
      };
    });
  }

  // ---- enrol course picker (§7) ---------------------------------------------

  async enrolCourses(user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      // Manager or admin launching the wizard.
      await this.scopeSvc.resolve(m, user, {}); // admin or manager; instructor→403
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 50));
      const params: unknown[] = [];
      // OP244: a deleted course keeps its published status, so leave it out here too.
      const where: string[] = [`c.status = 'published'`, `c.deleted_at IS NULL`];
      if (q.search) { params.push(`%${q.search}%`); where.push(`c.title ILIKE $${params.length}`); }
      if (q.category_id) { params.push(q.category_id); where.push(`c.category_id = $${params.length}`); }
      const whereSql = where.join(' AND ');
      const from = `FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
      params.push(pageSize); params.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT c.id course_id, c.title, cat.name category_name, c.cover_image_url cover_url,
                c.module_count, c.lesson_count, c.default_due_date_offset_days,
                CASE WHEN c.estimated_duration_minutes IS NOT NULL THEN ROUND(c.estimated_duration_minutes/60.0,1) ELSE NULL END AS default_duration_hours
         ${from} WHERE ${whereSql} ORDER BY c.title ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        data: rows.map((r: Record<string, unknown>) => ({
          course_id: r.course_id, title: r.title, category_name: r.category_name,
          cover_url: this.coverUrl(r.cover_url as string | null),
          module_count: r.module_count, lesson_count: r.lesson_count,
          default_duration_hours: r.default_duration_hours != null ? Number(r.default_duration_hours) : null,
          // OP194: the wizard offers "Course default (N days)" and starts on it when set.
          default_due_date_offset_days: r.default_due_date_offset_days ?? null,
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  // ---- manager enrol (§7) ---------------------------------------------------

  /** Validate the requested user_ids are enrollable by this caller (admin: any; manager: direct reports). */
  private async assertEnrollable(user: AccessTokenPayload, userIds: string[]): Promise<void> {
    if (!userIds.length) throw new BadRequestException({ error: { code: 'no_targets', message: 'Select at least one team member.' } });
    if ((user.roles ?? []).includes('tenant_admin')) return;
    await this.tenantDb.runInTenant(async (m) => {
      const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
      const allowed = new Set(scope.resolvedUserIds ?? []);
      const off = userIds.filter((id) => !allowed.has(id));
      if (off.length) throw new ForbiddenException({ error: { code: 'out_of_scope', message: 'One or more selected users are not your direct reports.' } });
    });
  }

  private assignBody(body: Record<string, unknown>) {
    const userIds = (body.user_ids as string[]) ?? [];
    return {
      body: {
        course_id: String(body.course_id ?? ''),
        targets: { user_ids: userIds },
        due_date_mode: body.due_date_mode as never,
        due_date_value: body.due_date_value,
        source_type_override: 'manager' as const,
        notify_in_app: body.notify_in_app !== false,
      },
      userIds,
    };
  }

  /** Preview a manager enrolment (step 3 review). */
  async enrolTeamDryRun(user: AccessTokenPayload, body: Record<string, unknown>) {
    const { body: assign, userIds } = this.assignBody(body);
    await this.assertEnrollable(user, userIds);
    return this.enrolments.dryRun(assign);
  }

  /** Commit a manager enrolment (step 4). */
  async enrolTeam(user: AccessTokenPayload, body: Record<string, unknown>, idempotencyKey?: string) {
    const { body: assign, userIds } = this.assignBody(body);
    await this.assertEnrollable(user, userIds);
    return this.enrolments.assign(assign, user, idempotencyKey);
  }

  private coverUrl(key: string | null): string | null {
    if (!key) return null;
    // A bare storage key is a /media/ file; a signed CDN link when the CDN is set up (SEC61).
    return servedMediaUrl(/^(https?:|data:|\/)/i.test(key) ? key : `/api/v1/media/${key}`);
  }
}
