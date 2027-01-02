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
exports.TopCoursesAggregator = void 0;
const common_1 = require("@nestjs/common");
const workspace_time_zone_1 = require("../../../common/workspace-time-zone");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
let TopCoursesAggregator = class TopCoursesAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await m.query(`
        WITH b AS (
          SELECT (date_trunc('month', now() AT TIME ZONE $1::text) AT TIME ZONE $1::text) AS cur_start
        )
        SELECT c.id AS course_id, c.title,
               COUNT(e.id)::int AS enrolment_count_this_month,
               CASE WHEN COUNT(e.id) > 0
                 THEN (COUNT(*) FILTER (WHERE e.completed_at >= (SELECT cur_start FROM b)))::float / COUNT(e.id)::float
                 ELSE NULL END AS completion_rate_this_month,
               -- LF49: four parts with no overlap (cancelled left out)
               COUNT(*) FILTER (WHERE e.status = 'completed')::int AS done,
               COUNT(*) FILTER (WHERE e.status = 'active' AND e.is_overdue)::int AS overdue,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NOT NULL)::int AS in_progress,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NULL)::int AS not_started
        FROM courses c
        JOIN enrolments e ON e.course_id = c.id AND e.enrolled_at >= (SELECT cur_start FROM b)
        WHERE c.status = 'published' AND c.archived_at IS NULL AND c.deleted_at IS NULL
        GROUP BY c.id, c.title
        HAVING COUNT(e.id) > 0
        ORDER BY enrolment_count_this_month DESC, c.id ASC
        LIMIT 5`, [await (0, workspace_time_zone_1.workspaceTimeZone)(m)]);
            return rows.map((r) => ({
                course_id: r.course_id,
                title: r.title,
                enrolment_count_this_month: Number(r.enrolment_count_this_month),
                completion_rate_this_month: r.completion_rate_this_month == null ? null : Math.round(Number(r.completion_rate_this_month) * 100) / 100,
                done: Number(r.done),
                in_progress: Number(r.in_progress),
                not_started: Number(r.not_started),
                overdue: Number(r.overdue),
            }));
        });
    }
};
exports.TopCoursesAggregator = TopCoursesAggregator;
exports.TopCoursesAggregator = TopCoursesAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], TopCoursesAggregator);
//# sourceMappingURL=top-courses.aggregator.js.map