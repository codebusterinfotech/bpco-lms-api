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
exports.KpisAggregator = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const workspace_time_zone_1 = require("../../../common/workspace-time-zone");
let KpisAggregator = class KpisAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        return this.tenantDb.runInTenant(async (m) => {
            const b = await this.bounds(m);
            const [learners, courses, completions, certs] = await Promise.all([
                this.learnersActive(m, b),
                this.activeCourses(m, b),
                this.completions(m, b),
                this.certsIssued(m, b),
            ]);
            return {
                learners_active_this_month: learners,
                active_courses: courses,
                course_completions_this_month: completions,
                certificates_issued_this_month: certs,
            };
        });
    }
    async bounds(m) {
        const [row] = await m.query(`
      WITH ist AS (SELECT now() AT TIME ZONE $1::text AS n),
           t AS (SELECT date_trunc('month', n) AS cur_ist, n FROM ist)
      SELECT
        (cur_ist AT TIME ZONE $1::text) AS cur_start,
        now() AS cur_end,
        ((cur_ist - interval '1 month') AT TIME ZONE $1::text) AS prev_start,
        (((cur_ist - interval '1 month') + (n - cur_ist)) AT TIME ZONE $1::text) AS prev_end
      FROM t`, [await (0, workspace_time_zone_1.workspaceTimeZone)(m)]);
        return row;
    }
    async count(m, sql, params) {
        const [row] = await m.query(sql, params);
        return Number(row.c);
    }
    async learnersActive(m, b) {
        const q = (s, e) => this.count(m, `SELECT COUNT(DISTINCT id)::int c FROM users WHERE last_login_at >= $1 AND last_login_at <= $2 AND deleted_at IS NULL`, [s, e]);
        return this.build(await q(b.cur_start, b.cur_end), await q(b.prev_start, b.prev_end), true);
    }
    async activeCourses(m, b) {
        const current = await this.count(m, `SELECT COUNT(*)::int c FROM courses WHERE status = 'published' AND archived_at IS NULL AND deleted_at IS NULL`, []);
        const previous = await this.count(m, `SELECT COUNT(*)::int c FROM courses
        WHERE published_at IS NOT NULL AND published_at <= $1
          AND (archived_at IS NULL OR archived_at > $1)
          AND (deleted_at IS NULL OR deleted_at > $1)`, [b.prev_end]);
        return this.build(current, previous, true);
    }
    async completions(m, b) {
        const q = (s, e) => this.count(m, `SELECT COUNT(*)::int c FROM enrolments WHERE completed_at >= $1 AND completed_at <= $2`, [s, e]);
        return this.build(await q(b.cur_start, b.cur_end), await q(b.prev_start, b.prev_end), true);
    }
    async certsIssued(m, b) {
        const q = (s, e) => this.count(m, `SELECT COUNT(*)::int c FROM certificates WHERE issued_at >= $1 AND issued_at <= $2 AND is_revoked = false`, [s, e]);
        return this.build(await q(b.cur_start, b.cur_end), await q(b.prev_start, b.prev_end), true);
    }
    build(current, previous, isFavourable) {
        const deltaPercent = previous === 0 ? 0 : ((current - previous) / previous) * 100;
        const direction = Math.abs(deltaPercent) < 0.5 ? 'flat' : deltaPercent > 0 ? 'up' : 'down';
        return {
            value: current,
            previous_value: previous,
            delta_percent: Math.round(deltaPercent * 10) / 10,
            direction,
            is_favourable: isFavourable,
        };
    }
};
exports.KpisAggregator = KpisAggregator;
exports.KpisAggregator = KpisAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], KpisAggregator);
//# sourceMappingURL=kpis.aggregator.js.map