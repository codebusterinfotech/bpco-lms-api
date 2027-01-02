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
exports.AlertsAggregator = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const course_storage_1 = require("../../courses/services/course-storage");
const GB = 1024 * 1024 * 1024;
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };
let AlertsAggregator = class AlertsAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run(subdomain) {
        return this.tenantDb.runInTenant(async (m) => {
            const [storage, certs, atRisk] = await Promise.all([
                this.storage(m, subdomain),
                this.certsExpiring(m),
                this.learnersAtRisk(m),
            ]);
            return [storage, certs, atRisk]
                .filter((a) => a !== null)
                .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.type.localeCompare(b.type));
        });
    }
    async storage(m, subdomain) {
        const [usedRow] = await m.query(course_storage_1.WORKSPACE_STORAGE_SQL);
        const [quotaRow] = await m.query(`SELECT t.storage_gb AS gb FROM public.tenants t WHERE t.subdomain = $1`, [subdomain]);
        const usedBytes = Number(usedRow?.b ?? 0);
        const quotaGb = Number(quotaRow?.gb ?? 0);
        if (!quotaGb)
            return null;
        const quotaBytes = quotaGb * GB;
        const ratio = usedBytes / quotaBytes;
        if (ratio < 0.8)
            return null;
        const usedGb = Math.round((usedBytes / GB) * 10) / 10;
        return {
            type: 'storage_quota_warning',
            severity: ratio >= 0.95 ? 'critical' : 'warning',
            title: `Storage ${Math.round(ratio * 100)}% used`,
            detail: `${usedGb} GB of ${quotaGb} GB`,
            action_label: 'Upgrade plan',
            action_kind: 'billing',
            action_route: null,
        };
    }
    async certsExpiring(m) {
        const [row] = await m.query(`
      SELECT COUNT(*)::int AS c FROM certificates
       WHERE is_revoked = false
         AND status IN ('active', 'expiring_soon')
         AND expires_at IS NOT NULL
         AND expires_at BETWEEN now() AND now() + interval '30 days'`);
        const count = Number(row.c);
        if (count < 1)
            return null;
        return {
            type: 'certificates_expiring',
            severity: 'info',
            title: `${count} certificate${count === 1 ? '' : 's'} expiring in 30 days`,
            detail: 'Learners can renew by retaking the source course',
            action_label: 'View certificates',
            action_kind: 'route',
            action_route: '/admin/reports/certificate-issuance?status=expiring_soon',
        };
    }
    async learnersAtRisk(m) {
        const [row] = await m.query(`SELECT COUNT(DISTINCT user_id)::int AS c FROM enrolments WHERE is_overdue = true AND status = 'active'`);
        const count = Number(row.c);
        if (count < 1)
            return null;
        return {
            type: 'learners_at_risk',
            severity: 'warning',
            title: `${count} learner${count === 1 ? '' : 's'} overdue on required courses`,
            detail: 'Past the due date on an active course',
            action_label: 'View at-risk report',
            action_kind: 'route',
            action_route: '/admin/reports/overdue-at-risk',
        };
    }
};
exports.AlertsAggregator = AlertsAggregator;
exports.AlertsAggregator = AlertsAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], AlertsAggregator);
//# sourceMappingURL=alerts.aggregator.js.map