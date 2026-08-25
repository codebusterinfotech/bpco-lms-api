// src/modules/reports/user-detail.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService } from './scope.service';
import { decryptEmailSafe } from '../../common/crypto/email-crypto';

/** M5 §3 — cross-course user detail tabs (enrolments / quiz-history / activity). */
@Injectable()
export class UserDetailService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly scopeSvc: ScopeService,
  ) {}

  /** Admin sees anyone; manager only direct reports. Others (or non-report) → 404. */
  private async assertVisible(m: EntityManager, user: AccessTokenPayload, targetId: string): Promise<void> {
    const roles = user.roles ?? [];
    const exists = await m.query(`SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL`, [targetId]);
    if (!exists.length) throw this.notFound();
    if (roles.includes('tenant_admin')) return;
    if (roles.includes('manager') && (await this.scopeSvc.assertManagerCanSeeUser(m, user.sub, targetId))) return;
    throw this.notFound(); // 404 (not 403) to avoid team-membership fishing
  }

  private page(q: Record<string, unknown>, def = 50) {
    return { page: Math.max(1, Number(q.page) || 1), pageSize: Math.min(100, Math.max(1, Number(q.page_size) || def)) };
  }

  /** Header profile for the detail page — scope-enforced (404 off-scope for managers). */
  async profile(userId: string, user: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertVisible(m, user, userId);
      const row = (await m.query(
        `SELECT u.id, u.name, u.email_enc, u.status, u.designation,
                d.id dept_id, d.name dept_name, mgr.id mgr_id, mgr.name mgr_name,
                u.last_login_at, u.last_login_country, u.created_at,
                ARRAY(SELECT role FROM user_roles ur WHERE ur.user_id = u.id) roles
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN users mgr ON mgr.id = u.manager_id
         WHERE u.id = $1`,
        [userId],
      ))[0];
      if (!row) throw this.notFound();
      return {
        id: row.id, name: row.name, email: decryptEmailSafe(row.email_enc), status: row.status, designation: row.designation ?? null,
        department: row.dept_id ? { id: row.dept_id, name: row.dept_name } : null,
        manager: row.mgr_id ? { id: row.mgr_id, name: row.mgr_name } : null,
        roles: row.roles ?? [],
        lastLoginAt: this.iso(row.last_login_at), lastLoginCountry: row.last_login_country ?? null,
        createdAt: this.iso(row.created_at),
        scope: roles(user),
      };
    });
  }

  async enrolments(userId: string, user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertVisible(m, user, userId);
      const pg = this.page(q);
      const params: unknown[] = [userId];
      const where: string[] = ['e.user_id = $1'];
      const status = String(q.status ?? 'any');
      if (status === 'overdue') where.push('e.is_overdue = true');
      else if (status !== 'any') { params.push(status); where.push(`e.status = $${params.length}`); }
      const whereSql = where.join(' AND ');
      const from = `FROM enrolments e JOIN courses c ON c.id = e.course_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
      params.push(pg.pageSize); params.push((pg.page - 1) * pg.pageSize);
      const rows = await m.query(
        `SELECT e.id enrolment_id, e.course_id, c.title course_title, e.source_type,
                e.status, e.progress_percent, e.enrolled_at, e.due_date, e.completed_at,
                e.last_accessed_at last_activity_at, e.is_overdue
         ${from} WHERE ${whereSql} ORDER BY e.enrolled_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        data: rows.map((r: Record<string, unknown>) => ({
          enrolment_id: r.enrolment_id, course_id: r.course_id, course_title: r.course_title,
          source_type: r.source_type, status: r.status,
          progress_percent: r.progress_percent != null ? Number(r.progress_percent) : 0,
          enrolled_at: this.iso(r.enrolled_at), due_date: this.iso(r.due_date), completed_at: this.iso(r.completed_at),
          last_activity_at: this.iso(r.last_activity_at), is_overdue: r.is_overdue,
        })),
        pagination: { page: pg.page, page_size: pg.pageSize, total, total_pages: Math.ceil(total / pg.pageSize) },
        scope: roles(user),
      };
    });
  }

  async quizHistory(userId: string, user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertVisible(m, user, userId);
      const pg = this.page(q);
      const params: unknown[] = [userId];
      const where: string[] = [`qa.user_id = $1`, `qa.status IN ('submitted','timed_out')`];
      if (q.course_id) { params.push(q.course_id); where.push(`c.id = $${params.length}`); }
      const result = String(q.result ?? 'any');
      if (result === 'pass') where.push('qa.passed = true');
      if (result === 'fail') where.push('qa.passed = false');
      const whereSql = where.join(' AND ');
      const from = `FROM quiz_attempts qa JOIN quizzes qz ON qz.id = qa.quiz_id JOIN courses c ON c.id = qz.course_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
      params.push(pg.pageSize); params.push((pg.page - 1) * pg.pageSize);
      const rows = await m.query(
        `SELECT qa.id attempt_id, c.id course_id, c.title course_title, qz.id quiz_id, qz.title quiz_title,
                qa.attempt_number, qa.submitted_at, qa.score_percent, qa.passed, qa.time_spent_seconds
         ${from} WHERE ${whereSql} ORDER BY qa.submitted_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        data: rows.map((r: Record<string, unknown>) => ({
          attempt_id: r.attempt_id, course_id: r.course_id, course_title: r.course_title,
          quiz_id: r.quiz_id, quiz_title: r.quiz_title, attempt_number: r.attempt_number,
          submitted_at: this.iso(r.submitted_at),
          score_percent: r.score_percent != null ? Number(r.score_percent) : null,
          result: r.passed ? 'pass' : 'fail', time_taken_seconds: r.time_spent_seconds,
        })),
        pagination: { page: pg.page, page_size: pg.pageSize, total, total_pages: Math.ceil(total / pg.pageSize) },
        scope: roles(user),
      };
    });
  }

  async activity(userId: string, user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertVisible(m, user, userId);
      const sessionsLimit = Math.min(100, Math.max(1, Number(q.sessions_limit) || 30));
      const lessonsLimit = Math.min(200, Math.max(1, Number(q.lessons_limit) || 50));
      const sessions = await m.query(
        `SELECT id, device_label, ip_country, created_at started_at, last_active_at,
                EXTRACT(EPOCH FROM (COALESCE(revoked_at, last_active_at) - created_at))::int duration_seconds
         FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [userId, sessionsLimit],
      );
      const lessons = await m.query(
        `SELECT lp.id lesson_progress_id, lp.lesson_id, l.title lesson_title, l.content_type lesson_type,
                l.course_id, c.title course_title, lp.updated_at, lp.status,
                lp.video_position_seconds, lp.pdf_last_page, lp.gallery_position
         FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN courses c ON c.id = l.course_id
         WHERE lp.user_id = $1 ORDER BY lp.updated_at DESC LIMIT $2`,
        [userId, lessonsLimit],
      );
      return {
        sessions: sessions.map((s: Record<string, unknown>) => ({
          id: s.id, device: s.device_label ?? 'Unknown device', ip_country: s.ip_country,
          started_at: this.iso(s.started_at), ended_at: null,
          duration_seconds: s.duration_seconds != null ? Number(s.duration_seconds) : null,
        })),
        recent_lessons: lessons.map((r: Record<string, unknown>) => ({
          lesson_progress_id: r.lesson_progress_id, lesson_id: r.lesson_id, lesson_title: r.lesson_title,
          lesson_type: r.lesson_type, course_id: r.course_id, course_title: r.course_title,
          updated_at: this.iso(r.updated_at), position_summary: this.positionSummary(r),
        })),
        scope: roles(user),
      };
    });
  }

  private positionSummary(r: Record<string, unknown>): string {
    const type = r.lesson_type as string;
    if (type === 'video' || type === 'audio') {
      const s = Number(r.video_position_seconds ?? 0);
      return this.mmss(s);
    }
    if (type === 'pdf') return r.pdf_last_page ? `page ${r.pdf_last_page}` : 'Not started';
    if (type === 'image_gallery') return r.gallery_position != null ? `image ${Number(r.gallery_position) + 1}` : 'Not started';
    if (type === 'text') return r.status === 'completed' ? 'Completed' : 'Reading';
    return r.status === 'completed' ? 'Completed' : 'In progress';
  }
  private mmss(s: number): string {
    const m = Math.floor(s / 60), sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }
  private iso(v: unknown): string | null { return v ? new Date(v as string).toISOString() : null; }
  private notFound() { return new NotFoundException({ error: { code: 'not_found', message: 'User not found.' } }); }
}

/** Scope echo: admin → tenant, manager → manager_team. */
function roles(user: AccessTokenPayload): string {
  return (user.roles ?? []).includes('tenant_admin') ? 'tenant' : 'manager_team';
}
