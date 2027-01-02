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
exports.SetupAggregator = exports.SETUP_HIDE_STEP = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
exports.SETUP_HIDE_STEP = 'dashboard_get_started';
let SetupAggregator = class SetupAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        return this.tenantDb.runInTenant(async (m) => {
            const [r] = await m.query(`SELECT
           EXISTS (SELECT 1 FROM tenant_settings WHERE logo_storage_key IS NOT NULL) AS logo_set,
           (SELECT COUNT(*)::int FROM courses WHERE deleted_at IS NULL) AS courses,
           (SELECT COUNT(*)::int FROM courses
             WHERE status = 'published' AND archived_at IS NULL AND deleted_at IS NULL) AS published,
           (SELECT COUNT(DISTINCT u.id)::int FROM users u
              JOIN user_roles r ON r.user_id = u.id AND r.role = 'learner'
             WHERE u.deleted_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM user_roles a WHERE a.user_id = u.id AND a.role = 'tenant_admin')) AS learners,
           (SELECT COUNT(*)::int FROM enrolments WHERE status <> 'cancelled') AS assigned,
           EXISTS (SELECT 1 FROM tenant_onboarding WHERE step_key = $1 AND dismissed) AS hidden`, [exports.SETUP_HIDE_STEP]);
            return {
                logo_set: r.logo_set === true,
                courses: Number(r.courses),
                published: Number(r.published),
                learners: Number(r.learners),
                assigned: Number(r.assigned),
                hidden: r.hidden === true,
            };
        });
    }
    async hide() {
        await this.tenantDb.runInTenant((m) => m.query(`INSERT INTO tenant_onboarding (step_key, dismissed, dismissed_at)
         VALUES ($1, true, now())
         ON CONFLICT (step_key) DO UPDATE SET dismissed = true, dismissed_at = now()`, [exports.SETUP_HIDE_STEP]));
    }
};
exports.SetupAggregator = SetupAggregator;
exports.SetupAggregator = SetupAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], SetupAggregator);
//# sourceMappingURL=setup.aggregator.js.map