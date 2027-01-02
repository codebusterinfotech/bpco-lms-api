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
exports.PeopleAggregator = exports.JUST_JOINED_DAYS = exports.NEW_JOINER_DAYS = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const workspace_time_zone_1 = require("../../../common/workspace-time-zone");
exports.NEW_JOINER_DAYS = 30;
exports.JUST_JOINED_DAYS = 7;
const NEW_JOINERS_SHOWN = 8;
const DEPARTMENTS_SHOWN = 8;
const LIVE_FROM = `
  FROM enrolments e
  JOIN users u ON u.id = e.user_id AND u.deleted_at IS NULL
  JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL`;
const LIVE_WHERE = `e.status IN ('active', 'completed')`;
let PeopleAggregator = class PeopleAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async onTimeRate() {
        const [r] = await this.tenantDb.runInTenant(async (m) => m.query(`
        WITH t AS (SELECT date_trunc('month', now() AT TIME ZONE $1::text) AS cur_ist,
                          now() AT TIME ZONE $1::text AS n),
             b AS (SELECT (cur_ist AT TIME ZONE $1::text) AS cs, now() AS ce,
                          ((cur_ist - interval '1 month') AT TIME ZONE $1::text) AS ps,
                          (((cur_ist - interval '1 month') + (n - cur_ist)) AT TIME ZONE $1::text) AS pe
                     FROM t)
        SELECT
          COUNT(*) FILTER (WHERE e.due_date >= b.cs AND e.due_date <= b.ce)::int AS cur_due,
          COUNT(*) FILTER (WHERE e.due_date >= b.cs AND e.due_date <= b.ce
                             AND e.completed_at IS NOT NULL AND e.completed_at <= e.due_date)::int AS cur_on_time,
          COUNT(*) FILTER (WHERE e.due_date >= b.ps AND e.due_date <= b.pe)::int AS prev_due,
          COUNT(*) FILTER (WHERE e.due_date >= b.ps AND e.due_date <= b.pe
                             AND e.completed_at IS NOT NULL AND e.completed_at <= e.due_date)::int AS prev_on_time
        ${LIVE_FROM}, b
         WHERE ${LIVE_WHERE} AND e.due_date IS NOT NULL`, [await (0, workspace_time_zone_1.workspaceTimeZone)(m)]));
        const pct = (onTime, due) => (due > 0 ? Math.round((onTime * 100) / due) : null);
        return {
            value: pct(Number(r.cur_on_time), Number(r.cur_due)),
            previous_value: pct(Number(r.prev_on_time), Number(r.prev_due)),
            due_count: Number(r.cur_due),
        };
    }
    async learningHoursTotal() {
        const [r] = await this.tenantDb.runInTenant((m) => m.query(`SELECT COALESCE(SUM(lp.time_spent_seconds), 0)::bigint AS s
           FROM lesson_progress lp JOIN users u ON u.id = lp.user_id AND u.deleted_at IS NULL`));
        return Math.round(Number(r.s) / 3600);
    }
    async departments() {
        const rows = await this.tenantDb.runInTenant((m) => m.query(`
        SELECT d.id AS department_id, d.name,
               COUNT(*) FILTER (WHERE e.status = 'completed')::int AS done,
               COUNT(*) FILTER (WHERE e.status = 'active' AND e.is_overdue)::int AS overdue,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NOT NULL)::int AS in_progress,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NULL)::int AS not_started
        ${LIVE_FROM}
          LEFT JOIN departments d ON d.id = u.department_id AND d.deleted_at IS NULL
         WHERE ${LIVE_WHERE}
        GROUP BY d.id, d.name
        ORDER BY (d.id IS NULL), overdue DESC, d.name`));
        const all = rows.map((r) => ({
            department_id: r.department_id, name: r.name,
            done: Number(r.done), in_progress: Number(r.in_progress), not_started: Number(r.not_started), overdue: Number(r.overdue),
        }));
        const named = all.filter((d) => d.department_id !== null).slice(0, DEPARTMENTS_SHOWN);
        const none = all.find((d) => d.department_id === null);
        return none ? [...named, none] : named;
    }
    async newJoiners() {
        const rows = await this.tenantDb.runInTenant(async (m) => m.query(`WITH today AS (SELECT (now() AT TIME ZONE $2::text)::date AS d),
              joiners AS (
                SELECT u.id, u.name, u.joining_date, dep.name AS department
                  FROM users u
                  LEFT JOIN departments dep ON dep.id = u.department_id AND dep.deleted_at IS NULL, today
                 WHERE u.deleted_at IS NULL AND u.status IN ('active', 'pending_invite')
                   AND u.joining_date IS NOT NULL
                   AND u.joining_date > today.d - $1::int AND u.joining_date <= today.d
              )
         SELECT j.id, j.name, j.department, to_char(j.joining_date, 'YYYY-MM-DD') AS joining_date,
                (SELECT today.d - j.joining_date FROM today) AS days_in,
                COUNT(e.id)::int AS assigned,
                COUNT(e.id) FILTER (WHERE e.status = 'completed')::int AS completed,
                COUNT(e.id) FILTER (WHERE e.status = 'active' AND e.is_overdue)::int AS overdue,
                COUNT(e.id) FILTER (WHERE e.status = 'active' AND e.started_at IS NOT NULL)::int AS started_open,
                (SELECT e2.id FROM enrolments e2 JOIN courses c2 ON c2.id = e2.course_id AND c2.deleted_at IS NULL
                  WHERE e2.user_id = j.id AND e2.status = 'active'
                  ORDER BY e2.is_overdue DESC, e2.due_date ASC NULLS LAST, e2.enrolled_at ASC LIMIT 1) AS remind_enrolment_id
           FROM joiners j
           LEFT JOIN enrolments e ON e.user_id = j.id AND e.status IN ('active', 'completed')
                AND EXISTS (SELECT 1 FROM courses c WHERE c.id = e.course_id AND c.deleted_at IS NULL)
          GROUP BY j.id, j.name, j.department, j.joining_date`, [exports.NEW_JOINER_DAYS, await (0, workspace_time_zone_1.workspaceTimeZone)(m)]));
        const rank = { behind: 0, not_started: 1, no_courses: 2, on_track: 3, just_joined: 4 };
        const items = rows.map((r) => {
            const assigned = Number(r.assigned);
            const completed = Number(r.completed);
            const days = Number(r.days_in);
            let status;
            if (Number(r.overdue) > 0)
                status = 'behind';
            else if (assigned === 0)
                status = days < exports.JUST_JOINED_DAYS ? 'just_joined' : 'no_courses';
            else if (days < exports.JUST_JOINED_DAYS)
                status = 'just_joined';
            else if (completed === 0 && Number(r.started_open) === 0)
                status = 'not_started';
            else
                status = 'on_track';
            return {
                user_id: r.id, name: r.name, department: r.department, joining_date: r.joining_date,
                assigned, completed, status, remind_enrolment_id: r.remind_enrolment_id ?? null,
            };
        });
        items.sort((a, b) => rank[a.status] - rank[b.status] || a.joining_date.localeCompare(b.joining_date));
        return { total: items.length, items: items.slice(0, NEW_JOINERS_SHOWN) };
    }
    async dueAhead() {
        const rows = await this.tenantDb.runInTenant(async (m) => m.query(`
        WITH w0 AS (SELECT date_trunc('week', now() AT TIME ZONE $1::text) AS s),
             weeks AS (SELECT generate_series((SELECT s FROM w0), (SELECT s FROM w0) + interval '3 weeks', interval '1 week') AS wk),
             due AS (
               SELECT date_trunc('week', e.due_date AT TIME ZONE $1::text) AS wk,
                      COUNT(*)::int AS due, COUNT(*) FILTER (WHERE e.status = 'completed')::int AS done
               ${LIVE_FROM}
               WHERE ${LIVE_WHERE}
                 AND e.due_date >= ((SELECT s FROM w0) AT TIME ZONE $1::text)
                 AND e.due_date <  (((SELECT s FROM w0) + interval '4 weeks') AT TIME ZONE $1::text)
               GROUP BY 1)
        SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start, COALESCE(d.due, 0)::int AS due, COALESCE(d.done, 0)::int AS done
          FROM weeks w LEFT JOIN due d ON d.wk = w.wk ORDER BY w.wk`, [await (0, workspace_time_zone_1.workspaceTimeZone)(m)]));
        return rows.map((r) => ({
            week_start: r.week_start, due: Number(r.due), done: Number(r.done),
        }));
    }
};
exports.PeopleAggregator = PeopleAggregator;
exports.PeopleAggregator = PeopleAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], PeopleAggregator);
//# sourceMappingURL=people.aggregator.js.map