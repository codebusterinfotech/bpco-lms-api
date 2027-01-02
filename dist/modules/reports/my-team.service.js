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
exports.MyTeamService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const scope_service_1 = require("./scope.service");
const admin_enrolments_service_1 = require("../enrolments/admin-enrolments.service");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const media_url_1 = require("../../common/media-url");
let MyTeamService = class MyTeamService {
    tenantDb;
    scopeSvc;
    enrolments;
    constructor(tenantDb, scopeSvc, enrolments) {
        this.tenantDb = tenantDb;
        this.scopeSvc = scopeSvc;
        this.enrolments = enrolments;
    }
    async dashboard(user) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
            const allIds = scope.resolvedUserIds ?? [];
            if (!allIds.length)
                return this.emptyDashboard();
            const ids = (await m.query(`SELECT id FROM users WHERE id = ANY($1::uuid[]) AND status = 'active'`, [allIds]))
                .map((r) => r.id);
            if (!ids.length)
                return this.emptyDashboard();
            const agg = (await m.query(`SELECT
           COUNT(DISTINCT e.user_id) FILTER (WHERE e.is_overdue)::int AS overdue_learners,
           COUNT(*) FILTER (WHERE e.due_date BETWEEN now() AND now() + interval '7 days' AND e.status='active')::int AS due_7,
           COUNT(*) FILTER (WHERE e.status='completed' AND e.completed_at >= now() - interval '14 days')::int AS recent_completed,
           AVG(e.progress_percent) FILTER (WHERE e.status='active') AS avg_progress
         FROM enrolments e WHERE e.user_id = ANY($1::uuid[])`, [ids]))[0];
            const recentlyCompleted = await m.query(`SELECT e.user_id, u.name user_name, c.title course_title, e.completed_at
         FROM enrolments e JOIN users u ON u.id = e.user_id JOIN courses c ON c.id = e.course_id
         WHERE e.user_id = ANY($1::uuid[]) AND e.status='completed' AND e.completed_at >= now() - interval '14 days'
         ORDER BY e.completed_at DESC LIMIT 5`, [ids]);
            const overdueLearners = await m.query(`SELECT e.user_id, u.name user_name, c.title course_title,
                GREATEST(0, now()::date - e.due_date::date) AS days_overdue, e.progress_percent
         FROM enrolments e JOIN users u ON u.id = e.user_id JOIN courses c ON c.id = e.course_id
         WHERE e.user_id = ANY($1::uuid[]) AND e.is_overdue = true
         ORDER BY days_overdue DESC LIMIT 5`, [ids]);
            return {
                team_size: ids.length,
                avg_completion_percent: agg.avg_progress != null ? Math.round(Number(agg.avg_progress) * 10) / 10 : 0,
                overdue_learner_count: agg.overdue_learners,
                due_next_7_days_count: agg.due_7,
                recently_completed_14d_count: agg.recent_completed,
                recently_completed: recentlyCompleted.map((r) => ({
                    user_id: r.user_id, user_name: r.user_name, course_title: r.course_title,
                    completed_at: r.completed_at ? new Date(r.completed_at).toISOString() : null,
                })),
                overdue_learners: overdueLearners.map((r) => ({
                    user_id: r.user_id, user_name: r.user_name, course_title: r.course_title,
                    days_overdue: Number(r.days_overdue), progress_percent: r.progress_percent != null ? Number(r.progress_percent) : 0,
                })),
                scope: 'manager_team',
                computed_at: new Date().toISOString(),
            };
        });
    }
    emptyDashboard() {
        return {
            team_size: 0, avg_completion_percent: 0, overdue_learner_count: 0, due_next_7_days_count: 0,
            recently_completed_14d_count: 0, recently_completed: [], overdue_learners: [],
            scope: 'manager_team', computed_at: new Date().toISOString(),
        };
    }
    async roster(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
            const ids = scope.resolvedUserIds ?? [];
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 50));
            if (!ids.length)
                return { data: [], pagination: { page, page_size: pageSize, total: 0, total_pages: 0 }, scope: 'manager_team' };
            const params = [ids];
            const where = [`u.id = ANY($1::uuid[])`];
            const status = String(q.status ?? 'active');
            if (status !== 'any') {
                params.push(status);
                where.push(`u.status = $${params.length}`);
            }
            if (q.search)
                where.push((0, email_crypto_1.nameOrEmailSearchSql)('u', String(q.search), params));
            if (q.department_id) {
                params.push(q.department_id);
                where.push(`u.department_id = $${params.length}`);
            }
            if (q.has_overdue === 'true')
                where.push(`EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.is_overdue = true)`);
            if (q.progress_below != null) {
                params.push(Number(q.progress_below));
                where.push(`EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.status='active' AND e.progress_percent < $${params.length})`);
            }
            const avgExpr = `(SELECT AVG(e.progress_percent) FROM enrolments e WHERE e.user_id=u.id AND e.status='active')`;
            if (q.progress_min != null) {
                params.push(Number(q.progress_min));
                where.push(`COALESCE(${avgExpr}, 0) >= $${params.length}`);
            }
            if (q.progress_max != null) {
                params.push(Number(q.progress_max));
                where.push(`COALESCE(${avgExpr}, 0) <= $${params.length}`);
            }
            const whereSql = where.join(' AND ');
            const from = `FROM users u LEFT JOIN departments d ON d.id = u.department_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
            params.push(pageSize);
            params.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT u.id user_id, u.name user_name, u.email_enc learner_email, u.designation, d.name department_name,
                (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.status='active')::int active_enrolments,
                (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.status='completed')::int completed_courses,
                (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.is_overdue=true)::int overdue_enrolments,
                (SELECT ROUND(AVG(e.progress_percent),1) FROM enrolments e WHERE e.user_id=u.id AND e.status='active') avg_progress_percent,
                (SELECT MAX(e.last_accessed_at) FROM enrolments e WHERE e.user_id=u.id) last_activity_at
         ${from} WHERE ${whereSql}
         ORDER BY (SELECT COUNT(*) FROM enrolments e WHERE e.user_id=u.id AND e.is_overdue=true) DESC,
                  COALESCE(${avgExpr}, 0) ASC, u.name ASC
         LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            return {
                data: rows.map((r) => ({
                    user_id: r.user_id, user_name: r.user_name, learner_email: (0, email_crypto_1.decryptEmailSafe)(r.learner_email), designation: r.designation, department_name: r.department_name,
                    active_enrolments: r.active_enrolments, completed_courses: r.completed_courses, overdue_enrolments: r.overdue_enrolments,
                    avg_progress_percent: r.avg_progress_percent != null ? Number(r.avg_progress_percent) : 0,
                    last_activity_at: r.last_activity_at ? new Date(r.last_activity_at).toISOString() : null,
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
                scope: 'manager_team',
            };
        });
    }
    async directReports(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
            const ids = scope.resolvedUserIds ?? [];
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 50));
            if (!ids.length)
                return { data: [], pagination: { page, page_size: pageSize, total: 0, total_pages: 0 }, scope: 'manager_team' };
            const whereParams = [ids];
            const where = [`u.id = ANY($1::uuid[])`, `u.status = 'active'`];
            if (q.search)
                where.push((0, email_crypto_1.nameOrEmailSearchSql)('u', String(q.search), whereParams));
            const courseId = (q.course_id ?? q.exclude_enrolled_in_course_id);
            if (courseId && (q.hide_enrolled === 'true' || q.exclude_enrolled_in_course_id)) {
                whereParams.push(courseId);
                where.push(`NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.course_id = $${whereParams.length} AND e.status IN ('active','completed'))`);
            }
            const whereSql = where.join(' AND ');
            const total = Number((await m.query(`SELECT COUNT(*)::int c FROM users u WHERE ${whereSql}`, whereParams))[0].c);
            const selParams = [...whereParams];
            let statusSelect = `NULL::text enrolment_status`;
            if (courseId) {
                selParams.push(courseId);
                statusSelect = `(SELECT CASE WHEN e.status='completed' THEN 'completed' WHEN e.status='active' THEN 'enrolled' ELSE NULL END
                        FROM enrolments e WHERE e.user_id = u.id AND e.course_id = $${selParams.length}
                        AND e.status IN ('active','completed') ORDER BY e.status LIMIT 1) enrolment_status`;
            }
            selParams.push(pageSize);
            selParams.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT u.id user_id, u.name user_name, u.email_enc, u.designation, u.avatar_url,
                d.name department_name, ${statusSelect}
         FROM users u LEFT JOIN departments d ON d.id = u.department_id
         WHERE ${whereSql} ORDER BY u.name ASC LIMIT $${selParams.length - 1} OFFSET $${selParams.length}`, selParams);
            return {
                data: rows.map(({ email_enc, ...r }) => ({
                    ...r,
                    email: (0, email_crypto_1.decryptEmailSafe)(email_enc),
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
                scope: 'manager_team',
            };
        });
    }
    async enrolCourses(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.scopeSvc.resolve(m, user, {});
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 50));
            const params = [];
            const where = [`c.status = 'published'`, `c.deleted_at IS NULL`];
            if (q.search) {
                params.push(`%${q.search}%`);
                where.push(`c.title ILIKE $${params.length}`);
            }
            if (q.category_id) {
                params.push(q.category_id);
                where.push(`c.category_id = $${params.length}`);
            }
            const whereSql = where.join(' AND ');
            const from = `FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, params))[0].c);
            params.push(pageSize);
            params.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT c.id course_id, c.title, cat.name category_name, c.cover_image_url cover_url,
                c.module_count, c.lesson_count, c.default_due_date_offset_days,
                CASE WHEN c.estimated_duration_minutes IS NOT NULL THEN ROUND(c.estimated_duration_minutes/60.0,1) ELSE NULL END AS default_duration_hours
         ${from} WHERE ${whereSql} ORDER BY c.title ASC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            return {
                data: rows.map((r) => ({
                    course_id: r.course_id, title: r.title, category_name: r.category_name,
                    cover_url: this.coverUrl(r.cover_url),
                    module_count: r.module_count, lesson_count: r.lesson_count,
                    default_duration_hours: r.default_duration_hours != null ? Number(r.default_duration_hours) : null,
                    default_due_date_offset_days: r.default_due_date_offset_days ?? null,
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
            };
        });
    }
    async assertEnrollable(user, userIds) {
        if (!userIds.length)
            throw new common_1.BadRequestException({ error: { code: 'no_targets', message: 'Select at least one team member.' } });
        if ((user.roles ?? []).includes('tenant_admin'))
            return;
        await this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { prefer: 'manager' });
            const allowed = new Set(scope.resolvedUserIds ?? []);
            const off = userIds.filter((id) => !allowed.has(id));
            if (off.length)
                throw new common_1.ForbiddenException({ error: { code: 'out_of_scope', message: 'One or more selected users are not your direct reports.' } });
        });
    }
    assignBody(body) {
        const userIds = body.user_ids ?? [];
        return {
            body: {
                course_id: String(body.course_id ?? ''),
                targets: { user_ids: userIds },
                due_date_mode: body.due_date_mode,
                due_date_value: body.due_date_value,
                source_type_override: 'manager',
                notify_in_app: body.notify_in_app !== false,
            },
            userIds,
        };
    }
    async enrolTeamDryRun(user, body) {
        const { body: assign, userIds } = this.assignBody(body);
        await this.assertEnrollable(user, userIds);
        return this.enrolments.dryRun(assign);
    }
    async enrolTeam(user, body, idempotencyKey) {
        const { body: assign, userIds } = this.assignBody(body);
        await this.assertEnrollable(user, userIds);
        return this.enrolments.assign(assign, user, idempotencyKey);
    }
    coverUrl(key) {
        if (!key)
            return null;
        return (0, media_url_1.servedMediaUrl)(/^(https?:|data:|\/)/i.test(key) ? key : `/api/v1/media/${key}`);
    }
};
exports.MyTeamService = MyTeamService;
exports.MyTeamService = MyTeamService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        scope_service_1.ScopeService,
        admin_enrolments_service_1.AdminEnrolmentsService])
], MyTeamService);
//# sourceMappingURL=my-team.service.js.map