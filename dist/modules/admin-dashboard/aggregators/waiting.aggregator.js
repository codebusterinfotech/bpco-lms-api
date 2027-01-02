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
exports.WaitingAggregator = exports.DRAFT_STALE_DAYS = exports.INVITE_WAIT_DAYS = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const course_storage_1 = require("../../courses/services/course-storage");
const GB = 1024 * 1024 * 1024;
exports.INVITE_WAIT_DAYS = 7;
exports.DRAFT_STALE_DAYS = 14;
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };
const TYPE_ORDER = [
    'learners_overdue', 'invites_pending', 'drafts_stale', 'certificates_expiring', 'storage_quota_warning',
];
let WaitingAggregator = class WaitingAggregator {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run(subdomain) {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await Promise.all([
                this.learnersOverdue(m),
                this.invitesPending(m),
                this.draftsStale(m),
                this.certificatesExpiring(m),
                this.storage(m, subdomain),
            ]);
            return rows
                .filter((r) => r !== null)
                .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
        });
    }
    iso(v) {
        return v == null ? null : new Date(v).toISOString();
    }
    async learnersOverdue(m) {
        const [r] = await m.query(`SELECT COUNT(DISTINCT e.user_id)::int AS c, MIN(e.due_date) AS oldest
         FROM enrolments e JOIN users u ON u.id = e.user_id AND u.deleted_at IS NULL
        WHERE e.is_overdue = true AND e.status = 'active'`);
        if (Number(r.c) < 1)
            return null;
        return {
            type: 'learners_overdue', severity: 'warning', count: Number(r.c), oldest_at: this.iso(r.oldest),
            action_label: 'Open overdue report', action_kind: 'route', action_route: '/admin/reports/overdue-at-risk',
        };
    }
    async invitesPending(m) {
        const [r] = await m.query(`SELECT COUNT(*)::int AS c, MIN(created_at) AS oldest FROM users
        WHERE deleted_at IS NULL AND status = 'pending_invite' AND invite_accepted_at IS NULL
          AND created_at <= now() - make_interval(days => $1)`, [exports.INVITE_WAIT_DAYS]);
        if (Number(r.c) < 1)
            return null;
        return {
            type: 'invites_pending', severity: 'info', count: Number(r.c), oldest_at: this.iso(r.oldest),
            action_label: 'Open users', action_kind: 'route', action_route: '/admin/users',
        };
    }
    async draftsStale(m) {
        const [r] = await m.query(`SELECT COUNT(*)::int AS c, MIN(updated_at) AS oldest FROM courses
        WHERE status = 'draft' AND deleted_at IS NULL AND archived_at IS NULL
          AND updated_at <= now() - make_interval(days => $1)`, [exports.DRAFT_STALE_DAYS]);
        if (Number(r.c) < 1)
            return null;
        return {
            type: 'drafts_stale', severity: 'info', count: Number(r.c), oldest_at: this.iso(r.oldest),
            action_label: 'Open courses', action_kind: 'route', action_route: '/admin/courses',
        };
    }
    async certificatesExpiring(m) {
        const [r] = await m.query(`SELECT COUNT(*)::int AS c, MIN(expires_at) AS soonest FROM certificates
        WHERE is_revoked = false AND status IN ('active', 'expiring_soon')
          AND expires_at IS NOT NULL AND expires_at BETWEEN now() AND now() + interval '30 days'`);
        if (Number(r.c) < 1)
            return null;
        return {
            type: 'certificates_expiring', severity: 'info', count: Number(r.c), oldest_at: this.iso(r.soonest),
            action_label: 'View certificates', action_kind: 'route',
            action_route: '/admin/reports/certificate-issuance?status=expiring_soon',
        };
    }
    async storage(m, subdomain) {
        const [used] = await m.query(course_storage_1.WORKSPACE_STORAGE_SQL);
        const [quota] = await m.query(`SELECT storage_gb AS gb FROM public.tenants WHERE subdomain = $1`, [subdomain]);
        const quotaGb = Number(quota?.gb ?? 0);
        if (!quotaGb)
            return null;
        const ratio = Number(used?.b ?? 0) / (quotaGb * GB);
        if (ratio < 0.8)
            return null;
        return {
            type: 'storage_quota_warning', severity: ratio >= 0.95 ? 'critical' : 'warning', count: Math.round(ratio * 100),
            oldest_at: null, ratio: Math.round(ratio * 1000) / 1000,
            action_label: 'Upgrade plan', action_kind: 'billing', action_route: null,
        };
    }
};
exports.WaitingAggregator = WaitingAggregator;
exports.WaitingAggregator = WaitingAggregator = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], WaitingAggregator);
//# sourceMappingURL=waiting.aggregator.js.map