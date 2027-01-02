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
exports.ReportsService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const scope_service_1 = require("./scope.service");
const email_crypto_1 = require("../../common/crypto/email-crypto");
class Params {
    values = [];
    add(v) { this.values.push(v); return `$${this.values.length}`; }
}
let ReportsService = class ReportsService {
    tenantDb;
    scopeSvc;
    constructor(tenantDb, scopeSvc) {
        this.tenantDb = tenantDb;
        this.scopeSvc = scopeSvc;
    }
    page(q, def = 50, max = 200) {
        const hardMax = q.__unbounded ? 1_000_001 : max;
        return {
            page: Math.max(1, Number(q.page) || 1),
            pageSize: Math.min(hardMax, Math.max(1, Number(q.page_size) || def)),
        };
    }
    scopeSql(scope, p, cols) {
        if (scope.scope === 'manager_team' && cols.user) {
            return `${cols.user} = ANY(${p.add(scope.resolvedUserIds ?? [])}::uuid[])`;
        }
        if (scope.scope === 'instructor_courses' && cols.course) {
            return `${cols.course} = ANY(${p.add(scope.resolvedCourseIds ?? [])}::uuid[])`;
        }
        return 'TRUE';
    }
    sortClause(sort, allowed, def) {
        const raw = String(sort ?? '');
        const [col, dir] = raw.split(':');
        const mapped = allowed[col];
        if (!mapped)
            return def;
        return `${mapped} ${dir?.toLowerCase() === 'asc' ? 'ASC' : 'DESC'}`;
    }
    paginated(data, total, pg, scope, filters, extra = {}) {
        return {
            data,
            pagination: { page: pg.page, page_size: pg.pageSize, total, total_pages: Math.ceil(total / pg.pageSize) },
            scope: scope.scope,
            filters_echoed: filters,
            ...extra,
        };
    }
    async complianceSnapshot(user) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, {});
            const p = new Params();
            const sc = this.scopeSql(scope, p, { user: 'e.user_id', course: 'e.course_id' });
            const row = (await m.query(`SELECT
           COUNT(*) FILTER (WHERE e.is_overdue)::int AS overdue_count,
           COUNT(*) FILTER (WHERE e.due_date BETWEEN now() AND now() + interval '7 days' AND e.status='active')::int AS due_next_7,
           COUNT(DISTINCT u.department_id) FILTER (WHERE e.is_overdue AND u.department_id IS NOT NULL)::int AS depts_at_risk
         FROM enrolments e JOIN users u ON u.id = e.user_id
         WHERE ${sc}`, p.values))[0];
            return {
                overdue_count: row.overdue_count,
                due_next_7_days_count: row.due_next_7,
                departments_at_risk_count: row.depts_at_risk,
                scope: scope.scope,
                computed_at: new Date().toISOString(),
            };
        });
    }
    async learnerProgress(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
            const pg = this.page(q);
            const p = new Params();
            const where = [this.scopeSql(scope, p, { user: 'e.user_id', course: 'e.course_id' })];
            if (q.course_id)
                where.push(`e.course_id = ${p.add(q.course_id)}`);
            if (q.department_id)
                where.push(`u.department_id = ${p.add(q.department_id)}`);
            if (q.cohort_id)
                where.push(`EXISTS (SELECT 1 FROM cohort_members cm WHERE cm.cohort_id = ${p.add(q.cohort_id)} AND cm.user_id = e.user_id)`);
            if (q.source_type)
                where.push(`e.source_type = ${p.add(q.source_type)}`);
            if (q.status === 'overdue')
                where.push(`e.is_overdue = true`);
            else if (q.status)
                where.push(`e.status = ${p.add(q.status)}`);
            if (q.progress_min != null)
                where.push(`e.progress_percent >= ${p.add(Number(q.progress_min))}`);
            if (q.progress_max != null)
                where.push(`e.progress_percent <= ${p.add(Number(q.progress_max))}`);
            if (q.date_from)
                where.push(`e.enrolled_at::date >= ${p.add(q.date_from)}`);
            if (q.date_to)
                where.push(`e.enrolled_at::date <= ${p.add(q.date_to)}`);
            const whereSql = where.join(' AND ');
            const from = `FROM enrolments e JOIN users u ON u.id = e.user_id JOIN courses c ON c.id = e.course_id LEFT JOIN departments d ON d.id = u.department_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, p.values))[0].c);
            const sort = this.sortClause(q.sort, {
                enrolled_date: 'e.enrolled_at', due_date: 'e.due_date', progress_percent: 'e.progress_percent', learner_name: 'u.name', last_activity: 'e.last_accessed_at',
            }, 'e.enrolled_at DESC');
            p.add(pg.pageSize);
            p.add((pg.page - 1) * pg.pageSize);
            const rows = await m.query(`SELECT e.id enrolment_id, e.user_id learner_id, u.name learner_name, u.designation,
                u.department_id, d.name department_name, e.course_id, c.title course_title,
                e.source_type enrolment_source, e.enrolled_at::date enrolled_date, e.due_date::date due_date,
                e.progress_percent, e.status, e.is_overdue, e.last_accessed_at last_activity,
                (SELECT COALESCE(SUM(time_spent_seconds),0) FROM lesson_progress lp WHERE lp.enrolment_id = e.id) AS time_spent_seconds
         ${from} WHERE ${whereSql} ORDER BY ${sort} NULLS LAST LIMIT $${p.values.length - 1} OFFSET $${p.values.length}`, p.values);
            return this.paginated(rows.map((r) => ({
                ...r,
                progress_percent: r.progress_percent != null ? Number(r.progress_percent) : 0,
                time_spent_seconds: Number(r.time_spent_seconds),
                last_activity: r.last_activity ? new Date(r.last_activity).toISOString() : null,
            })), total, pg, scope, q);
        });
    }
    async departmentSummary(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { adminOnly: true });
            const pg = this.page(q);
            const p = new Params();
            const courseJoin = q.course_id ? `AND e.course_id = ${p.add(q.course_id)}` : '';
            const having = (q.include_departments_with_zero_enrolments === 'true' || q.include_departments_with_zero_enrolments === true) ? '' : 'HAVING COUNT(e.id) > 0';
            const from = `FROM departments d
        LEFT JOIN users u ON u.department_id = d.id AND u.deleted_at IS NULL
        LEFT JOIN enrolments e ON e.user_id = u.id ${courseJoin}`;
            const rowsAll = await m.query(`SELECT d.id department_id, d.name department_name,
                COUNT(DISTINCT u.id)::int total_learners,
                COUNT(*) FILTER (WHERE e.status='active')::int active_enrolments,
                COUNT(*) FILTER (WHERE e.status='completed')::int completed_count,
                COUNT(e.id)::int total_enrolments,
                COUNT(*) FILTER (WHERE e.is_overdue)::int overdue_count,
                AVG(EXTRACT(EPOCH FROM (e.completed_at - e.enrolled_at))/86400) FILTER (WHERE e.completed_at IS NOT NULL) avg_completion_days
         ${from}
         WHERE d.deleted_at IS NULL
         GROUP BY d.id, d.name ${having}
         ORDER BY ${this.sortClause(q.sort, { department_name: 'd.name', total_learners: 'COUNT(DISTINCT u.id)', completed_count: `COUNT(*) FILTER (WHERE e.status='completed')` }, 'd.name ASC')}`, p.values);
            const total = rowsAll.length;
            const start = (pg.page - 1) * pg.pageSize;
            const rows = rowsAll.slice(start, start + pg.pageSize).map((r) => {
                const totalEnr = Number(r.total_enrolments);
                return {
                    department_id: r.department_id, department_name: r.department_name,
                    total_learners: r.total_learners, active_enrolments: r.active_enrolments,
                    completed_count: r.completed_count,
                    completed_percent: totalEnr ? Math.round((Number(r.completed_count) / totalEnr) * 1000) / 10 : 0,
                    overdue_count: r.overdue_count,
                    overdue_percent: totalEnr ? Math.round((Number(r.overdue_count) / totalEnr) * 1000) / 10 : 0,
                    avg_completion_days: r.avg_completion_days != null ? Math.round(Number(r.avg_completion_days) * 10) / 10 : null,
                };
            });
            return this.paginated(rows, total, pg, scope, q);
        });
    }
    async overdueAtRisk(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
            const pg = this.page(q);
            const p = new Params();
            const where = [this.scopeSql(scope, p, { user: 'e.user_id', course: 'e.course_id' })];
            const risk = String(q.risk_type ?? 'any');
            const overdue = `e.is_overdue = true`;
            const dueSoon = `e.due_date BETWEEN now() AND now() + interval '7 days' AND e.status='active'`;
            const atRisk = `e.due_date BETWEEN now() AND now() + interval '7 days' AND e.progress_percent < 50 AND e.status='active'`;
            if (risk === 'overdue')
                where.push(overdue);
            else if (risk === 'due_soon')
                where.push(dueSoon);
            else if (risk === 'at_risk')
                where.push(atRisk);
            else
                where.push(`(${overdue} OR ${dueSoon})`);
            if (q.department_id)
                where.push(`u.department_id = ${p.add(q.department_id)}`);
            if (q.manager_id)
                where.push(`u.manager_id = ${p.add(q.manager_id)}`);
            if (q.course_id)
                where.push(`e.course_id = ${p.add(q.course_id)}`);
            if (q.cohort_id)
                where.push(`EXISTS (SELECT 1 FROM cohort_members cm WHERE cm.cohort_id = ${p.add(q.cohort_id)} AND cm.user_id = e.user_id)`);
            const whereSql = where.join(' AND ');
            const from = `FROM enrolments e JOIN users u ON u.id = e.user_id JOIN courses c ON c.id = e.course_id
        LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users mgr ON mgr.id = u.manager_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, p.values))[0].c);
            const cp = new Params();
            const scopeWhere = [this.scopeSql(scope, cp, { user: 'e.user_id', course: 'e.course_id' })];
            if (q.department_id)
                scopeWhere.push(`u.department_id = ${cp.add(q.department_id)}`);
            if (q.cohort_id)
                scopeWhere.push(`EXISTS (SELECT 1 FROM cohort_members cm WHERE cm.cohort_id = ${cp.add(q.cohort_id)} AND cm.user_id = e.user_id)`);
            const countRow = (await m.query(`SELECT COUNT(*) FILTER (WHERE ${overdue} OR ${dueSoon})::int any_c,
                COUNT(*) FILTER (WHERE ${overdue})::int overdue_c,
                COUNT(*) FILTER (WHERE ${dueSoon})::int due_soon_c,
                COUNT(*) FILTER (WHERE ${atRisk})::int at_risk_c
         ${from} WHERE ${scopeWhere.join(' AND ')}`, cp.values))[0];
            const riskCounts = {
                any: Number(countRow.any_c), overdue: Number(countRow.overdue_c),
                due_soon: Number(countRow.due_soon_c), at_risk: Number(countRow.at_risk_c),
            };
            p.add(pg.pageSize);
            p.add((pg.page - 1) * pg.pageSize);
            const rows = await m.query(`SELECT e.id enrolment_id, e.user_id learner_id, u.name learner_name, u.email_enc learner_email_enc,
                u.designation, d.name department_name, mgr.name manager_name, c.title course_title,
                e.enrolled_at::date enrolled_date, e.due_date::date due_date, e.progress_percent,
                e.last_accessed_at last_activity, e.is_overdue,
                CASE WHEN e.is_overdue THEN GREATEST(0, (now()::date - e.due_date::date)) ELSE NULL END AS days_overdue,
                CASE WHEN NOT e.is_overdue AND e.due_date IS NOT NULL THEN GREATEST(0, (e.due_date::date - now()::date)) ELSE NULL END AS days_until_due
         ${from} WHERE ${whereSql}
         ORDER BY days_overdue DESC NULLS LAST, days_until_due ASC NULLS LAST
         LIMIT $${p.values.length - 1} OFFSET $${p.values.length}`, p.values);
            return this.paginated(rows.map((r) => ({
                enrolment_id: r.enrolment_id, learner_id: r.learner_id, learner_name: r.learner_name,
                learner_email: (0, email_crypto_1.decryptEmailSafe)(r.learner_email_enc), designation: r.designation,
                department_name: r.department_name, manager_name: r.manager_name, course_title: r.course_title,
                enrolled_date: r.enrolled_date,
                due_date: r.due_date, days_overdue: r.days_overdue != null ? Number(r.days_overdue) : null,
                days_until_due: r.days_until_due != null ? Number(r.days_until_due) : null,
                progress_percent: r.progress_percent != null ? Number(r.progress_percent) : 0,
                last_activity: r.last_activity ? new Date(r.last_activity).toISOString() : null,
            })), total, pg, scope, q, { risk_counts: riskCounts });
        });
    }
    async quizPerformance(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
            const view = String(q.view ?? 'aggregate') === 'attempts' ? 'attempts' : 'aggregate';
            const pg = this.page(q);
            const p = new Params();
            const where = [
                this.scopeSql(scope, p, { user: 'qa.user_id', course: 'c.id' }),
                `qa.status IN ('submitted','timed_out')`,
            ];
            if (q.course_id)
                where.push(`c.id = ${p.add(q.course_id)}`);
            if (q.quiz_id)
                where.push(`qa.quiz_id = ${p.add(q.quiz_id)}`);
            if (q.department_id)
                where.push(`u.department_id = ${p.add(q.department_id)}`);
            const passFilter = String(q.result ?? 'any');
            const from = `FROM quiz_attempts qa
        JOIN quizzes qz ON qz.id = qa.quiz_id
        JOIN courses c ON c.id = qz.course_id
        JOIN users u ON u.id = qa.user_id
        LEFT JOIN departments d ON d.id = u.department_id`;
            if (view === 'aggregate') {
                if (passFilter === 'pass')
                    where.push(`qa.passed = true`);
                if (passFilter === 'fail')
                    where.push(`qa.passed = false`);
                const whereSql = where.join(' AND ');
                const grouped = `SELECT qa.user_id learner_id, u.name learner_name, u.email_enc learner_email_enc, d.name department_name, c.title course_title,
                 qa.quiz_id, qz.title quiz_title, MAX(qa.score_percent) best_score_percent, COUNT(*)::int attempt_count,
                 bool_or(qa.passed) any_pass, MAX(qa.submitted_at) best_attempt_at
          ${from} WHERE ${whereSql}
          GROUP BY qa.user_id, u.name, u.email_enc, d.name, c.title, qa.quiz_id, qz.title`;
                const total = Number((await m.query(`SELECT COUNT(*)::int c FROM (${grouped}) g`, p.values))[0].c);
                const sort = this.sortClause(q.sort, { best_score_percent: 'best_score_percent', attempt_count: 'attempt_count', best_attempt_at: 'best_attempt_at' }, 'best_score_percent DESC');
                p.add(pg.pageSize);
                p.add((pg.page - 1) * pg.pageSize);
                const rows = await m.query(`SELECT * FROM (${grouped}) g ORDER BY ${sort} NULLS LAST LIMIT $${p.values.length - 1} OFFSET $${p.values.length}`, p.values);
                return this.paginated(rows.map((r) => ({
                    learner_id: r.learner_id, learner_name: r.learner_name, learner_email: (0, email_crypto_1.decryptEmailSafe)(r.learner_email_enc), department_name: r.department_name,
                    course_title: r.course_title, quiz_id: r.quiz_id, quiz_title: r.quiz_title,
                    best_score_percent: r.best_score_percent != null ? Number(r.best_score_percent) : null,
                    attempt_count: r.attempt_count, final_result: r.any_pass ? 'pass' : 'fail',
                    best_attempt_at: r.best_attempt_at ? new Date(r.best_attempt_at).toISOString() : null,
                })), total, pg, scope, q, { view });
            }
            if (passFilter === 'pass')
                where.push(`qa.passed = true`);
            if (passFilter === 'fail')
                where.push(`qa.passed = false AND qa.status <> 'timed_out'`);
            if (passFilter === 'timeout')
                where.push(`qa.status = 'timed_out'`);
            const whereSql = where.join(' AND ');
            const total = Number((await m.query(`SELECT COUNT(*)::int c ${from} WHERE ${whereSql}`, p.values))[0].c);
            const sort = this.sortClause(q.sort, { attempted_at: 'qa.submitted_at', score_percent: 'qa.score_percent', time_taken_seconds: 'qa.time_spent_seconds' }, 'qa.submitted_at DESC');
            p.add(pg.pageSize);
            p.add((pg.page - 1) * pg.pageSize);
            const rows = await m.query(`SELECT qa.id attempt_id, qa.user_id learner_id, u.name learner_name, u.email_enc learner_email_enc, d.name department_name, c.title course_title,
                qz.title quiz_title, qa.attempt_number, qa.submitted_at attempted_at, qa.score_percent,
                qa.passed, qa.status, qa.time_spent_seconds
         ${from} WHERE ${whereSql} ORDER BY ${sort} NULLS LAST LIMIT $${p.values.length - 1} OFFSET $${p.values.length}`, p.values);
            return this.paginated(rows.map((r) => ({
                attempt_id: r.attempt_id, learner_id: r.learner_id, learner_name: r.learner_name, learner_email: (0, email_crypto_1.decryptEmailSafe)(r.learner_email_enc),
                department_name: r.department_name, course_title: r.course_title, quiz_title: r.quiz_title,
                attempt_number: r.attempt_number, attempted_at: r.attempted_at ? new Date(r.attempted_at).toISOString() : null,
                score_percent: r.score_percent != null ? Number(r.score_percent) : null,
                result: r.passed ? 'pass' : (r.status === 'timed_out' ? 'timeout' : 'fail'), time_taken_seconds: r.time_spent_seconds,
            })), total, pg, scope, q, { view });
        });
    }
};
exports.ReportsService = ReportsService;
exports.ReportsService = ReportsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        scope_service_1.ScopeService])
], ReportsService);
//# sourceMappingURL=reports.service.js.map