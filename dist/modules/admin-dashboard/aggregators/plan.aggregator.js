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
exports.PlanAggregator = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const course_storage_1 = require("../../courses/services/course-storage");
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
const workspace_status_1 = require("../../../common/workspace-status");
const GB = 1024 ** 3;
let PlanAggregator = class PlanAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run(subdomain) {
        return this.tenantDb.runInTenant(async (m) => {
            const [t] = await m.query(`SELECT t.status, t.expires_at, t.trial_ends_at, t.grace_ends_at, t.max_users, t.storage_gb, p.name AS plan_name
           FROM public.tenants t LEFT JOIN public.plans p ON p.id = t.plan_id
          WHERE t.subdomain = $1`, [subdomain]);
            const [users] = await m.query(workspace_limits_service_1.USERS_HOLDING_A_PLACE_SQL);
            const [storage] = await m.query(course_storage_1.WORKSPACE_STORAGE_SQL);
            const status = (0, workspace_status_1.effectiveStatus)({ status: t.status, expiresAt: t.expires_at ? new Date(t.expires_at) : null });
            const state = ['trial', 'active', 'grace', 'paused', 'suspended'].includes(status)
                ? status
                : 'active';
            const iso = (v) => (v ? new Date(v).toISOString() : null);
            return {
                plan_name: t.plan_name ?? null,
                state,
                trial_ends_at: state === 'trial' ? iso(t.trial_ends_at) : null,
                grace_ends_at: state === 'grace' ? iso(t.grace_ends_at) : null,
                users_used: Number(users.n),
                users_max: t.max_users ? Number(t.max_users) : null,
                storage_used_bytes: Number(storage?.b ?? 0),
                storage_max_bytes: t.storage_gb ? Number(t.storage_gb) * GB : null,
            };
        });
    }
};
exports.PlanAggregator = PlanAggregator;
exports.PlanAggregator = PlanAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], PlanAggregator);
//# sourceMappingURL=plan.aggregator.js.map