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
exports.TrendChartAggregator = void 0;
const common_1 = require("@nestjs/common");
const workspace_time_zone_1 = require("../../../common/workspace-time-zone");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
let TrendChartAggregator = class TrendChartAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        const rows = await this.tenantDb.runInTenant(async (m) => m.query(`
        WITH ist_now AS (SELECT now() AT TIME ZONE $1::text AS n),
             start_ist AS (SELECT date_trunc('week', n) - interval '5 weeks' AS s FROM ist_now),
             weeks AS (
               SELECT generate_series((SELECT s FROM start_ist), (SELECT s FROM start_ist) + interval '5 weeks', interval '1 week') AS wk
             ),
             enrolled AS (
               SELECT date_trunc('week', enrolled_at AT TIME ZONE $1::text) AS wk, COUNT(*)::int c
               FROM enrolments
               WHERE enrolled_at >= ((SELECT s FROM start_ist) AT TIME ZONE $1::text)
               GROUP BY 1
             ),
             finished AS (
               SELECT date_trunc('week', completed_at AT TIME ZONE $1::text) AS wk, COUNT(*)::int c
               FROM enrolments
               WHERE completed_at >= ((SELECT s FROM start_ist) AT TIME ZONE $1::text)
               GROUP BY 1
             )
        SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start,
               COALESCE(e.c, 0)::int AS enrolled, COALESCE(f.c, 0)::int AS finished
        FROM weeks w
        LEFT JOIN enrolled e ON e.wk = w.wk
        LEFT JOIN finished f ON f.wk = w.wk
        ORDER BY w.wk`, [await (0, workspace_time_zone_1.workspaceTimeZone)(m)]));
        return {
            title: 'Enrolments over time',
            period: 'last_6_weeks',
            unit: 'enrolments per week',
            points: rows.map((r) => ({ week_start: r.week_start, value: Number(r.enrolled) })),
            completion_points: rows.map((r) => ({ week_start: r.week_start, value: Number(r.finished) })),
        };
    }
};
exports.TrendChartAggregator = TrendChartAggregator;
exports.TrendChartAggregator = TrendChartAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], TrendChartAggregator);
//# sourceMappingURL=trend-chart.aggregator.js.map