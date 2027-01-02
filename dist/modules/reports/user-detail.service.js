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
exports.UserDetailService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const scope_service_1 = require("./scope.service");
const email_crypto_1 = require("../../common/crypto/email-crypto");
let UserDetailService = class UserDetailService {
    tenantDb;
    scopeSvc;
    constructor(tenantDb, scopeSvc) {
        this.tenantDb = tenantDb;
        this.scopeSvc = scopeSvc;
    }
    async assertVisible(m, user, targetId) {
        const roles = user.roles ?? [];
        const exists = await m.query(`SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL`, [targetId]);
        if (!exists.length)
            throw this.notFound();
        if (roles.includes('tenant_admin'))
            return;
        if (roles.includes('manager') && (await this.scopeSvc.assertManagerCanSeeUser(m, user.sub, targetId)))
            return;
        throw this.notFound();
    }
    page(q, def = 50) {
        return { page: Math.max(1, Number(q.page) || 1), pageSize: Math.min(100, Math.max(1, Number(q.page_size) || def)) };
    }
    async profile(userId, user) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertVisible(m, user, userId);
            const row = (await m.query(`SELECT u.id, u.name, u.email_enc, u.status, u.designation,
                d.id dept_id, d.name dept_name, mgr.id mgr_id, mgr.name mgr_name,
                u.last_login_at, u.last_login_country, u.created_at,
                ARRAY(SELECT role FROM user_roles ur WHERE ur.user_id = u.id) roles
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN users mgr ON mgr.id = u.manager_id
         WHERE u.id = $1`, [userId]))[0];
            if (!row)
                throw this.notFound();
            return {
                id: row.id, name: row.name, email: (0, email_crypto_1.decryptEmailSafe)(row.email_enc), status: row.status, designation: row.designation ?? null,
                department: row.dept_id ? { id: row.dept_id, name: row.dept_name } : null,
                manager: row.mgr_id ? { id: row.mgr_id, name: row.mgr_name } : null,
                roles: row.roles ?? [],
                lastLoginAt: this.iso(row.last_login_at), lastLoginCountry: row.last_login_country ?? null,
                createdAt: this.iso(row.created_at),
                scope: roles(user),
            };
        });
    }
    async enrolments(userId, user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertVisible(m, user, userId);
            const pg = this.page(q);
            const params = [userId];
            const where = ['e.user_id = $1'];
            const status = String(q.status ?? 'any');
            if (status === 'overdue')
                where.push('e.is_overdue = true');
            else if (status !== 'any') {
                params.push(status);
                where.push(`e.status = $${params.length}`);
            }
            const whereSql = where.join(' AND ');
            const from = `FROM enrolments e JOIN courses c ON c.id = e.course_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
            params.push(pg.pageSize);
            params.push((pg.page - 1) * pg.pageSize);
            const rows = await m.query(`SELECT e.id enrolment_id, e.course_id, c.title course_title, e.source_type,
                e.status, e.progress_percent, e.enrolled_at, e.due_date, e.completed_at,
                e.last_accessed_at last_activity_at, e.is_overdue
         ${from} WHERE ${whereSql} ORDER BY e.enrolled_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            return {
                data: rows.map((r) => ({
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
    async quizHistory(userId, user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertVisible(m, user, userId);
            const pg = this.page(q);
            const params = [userId];
            const where = [`qa.user_id = $1`, `qa.status IN ('submitted','timed_out')`];
            if (q.course_id) {
                params.push(q.course_id);
                where.push(`c.id = $${params.length}`);
            }
            const result = String(q.result ?? 'any');
            if (result === 'pass')
                where.push('qa.passed = true');
            if (result === 'fail')
                where.push('qa.passed = false');
            const whereSql = where.join(' AND ');
            const from = `FROM quiz_attempts qa JOIN quizzes qz ON qz.id = qa.quiz_id JOIN courses c ON c.id = qz.course_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
            params.push(pg.pageSize);
            params.push((pg.page - 1) * pg.pageSize);
            const rows = await m.query(`SELECT qa.id attempt_id, c.id course_id, c.title course_title, qz.id quiz_id, qz.title quiz_title,
                qa.attempt_number, qa.submitted_at, qa.score_percent, qa.passed, qa.time_spent_seconds
         ${from} WHERE ${whereSql} ORDER BY qa.submitted_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            return {
                data: rows.map((r) => ({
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
    async activity(userId, user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertVisible(m, user, userId);
            const sessionsLimit = Math.min(100, Math.max(1, Number(q.sessions_limit) || 30));
            const lessonsLimit = Math.min(200, Math.max(1, Number(q.lessons_limit) || 50));
            const sessions = await m.query(`SELECT id, device_label, ip_country, created_at started_at, last_active_at,
                EXTRACT(EPOCH FROM (COALESCE(revoked_at, last_active_at) - created_at))::int duration_seconds
         FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`, [userId, sessionsLimit]);
            const lessons = await m.query(`SELECT lp.id lesson_progress_id, lp.lesson_id, l.title lesson_title, l.content_type lesson_type,
                l.course_id, c.title course_title, lp.updated_at, lp.status,
                lp.video_position_seconds, lp.pdf_last_page, lp.gallery_position
         FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN courses c ON c.id = l.course_id
         WHERE lp.user_id = $1 ORDER BY lp.updated_at DESC LIMIT $2`, [userId, lessonsLimit]);
            return {
                sessions: sessions.map((s) => ({
                    id: s.id, device: s.device_label ?? 'Unknown device', ip_country: s.ip_country,
                    started_at: this.iso(s.started_at), ended_at: null,
                    duration_seconds: s.duration_seconds != null ? Number(s.duration_seconds) : null,
                })),
                recent_lessons: lessons.map((r) => ({
                    lesson_progress_id: r.lesson_progress_id, lesson_id: r.lesson_id, lesson_title: r.lesson_title,
                    lesson_type: r.lesson_type, course_id: r.course_id, course_title: r.course_title,
                    updated_at: this.iso(r.updated_at), position_summary: this.positionSummary(r),
                })),
                scope: roles(user),
            };
        });
    }
    positionSummary(r) {
        const type = r.lesson_type;
        if (type === 'video' || type === 'audio') {
            const s = Number(r.video_position_seconds ?? 0);
            return this.mmss(s);
        }
        if (type === 'pdf')
            return r.pdf_last_page ? `page ${r.pdf_last_page}` : 'Not started';
        if (type === 'image_gallery')
            return r.gallery_position != null ? `image ${Number(r.gallery_position) + 1}` : 'Not started';
        if (type === 'text')
            return r.status === 'completed' ? 'Completed' : 'Reading';
        return r.status === 'completed' ? 'Completed' : 'In progress';
    }
    mmss(s) {
        const m = Math.floor(s / 60), sec = s % 60;
        return `${m}:${sec.toString().padStart(2, '0')}`;
    }
    iso(v) { return v ? new Date(v).toISOString() : null; }
    notFound() { return new common_1.NotFoundException({ error: { code: 'not_found', message: 'User not found.' } }); }
};
exports.UserDetailService = UserDetailService;
exports.UserDetailService = UserDetailService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        scope_service_1.ScopeService])
], UserDetailService);
function roles(user) {
    return (user.roles ?? []).includes('tenant_admin') ? 'tenant' : 'manager_team';
}
//# sourceMappingURL=user-detail.service.js.map