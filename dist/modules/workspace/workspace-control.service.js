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
exports.WorkspaceControlService = exports.SETTABLE_STATUSES = void 0;
const common_1 = require("@nestjs/common");
const workspace_status_1 = require("../../common/workspace-status");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const audit_service_1 = require("../../common/services/audit.service");
const brand_1 = require("../../common/brand");
exports.SETTABLE_STATUSES = ['trial', 'active', 'grace', 'paused', 'suspended'];
let WorkspaceControlService = class WorkspaceControlService {
    tenantDb;
    audit;
    constructor(tenantDb, audit) {
        this.tenantDb = tenantDb;
        this.audit = audit;
    }
    async logForCustomer(schema, action, before, after, details) {
        await this.audit.logInSchema(schema, {
            action,
            category: 'org',
            entityType: 'workspace',
            entityLabel: 'Workspace',
            actorLabel: (0, brand_1.displayName)(),
            actorRole: 'elevityhub',
            before,
            after,
            details: details,
        });
    }
    async setStatus(tenantId, status, opts) {
        const { reason, endsAt } = opts;
        const [tenant] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT id, status, schema_name FROM public.tenants WHERE id = $1 AND deleted_at IS NULL`, [tenantId]));
        if (!tenant)
            throw new common_1.NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
        if (status === 'paused' && reason && !workspace_status_1.PAUSE_REASONS.includes(reason)) {
            throw new common_1.BadRequestException({ code: 'VALIDATION_FAILED', message: `reason must be one of ${workspace_status_1.PAUSE_REASONS.join(', ')}` });
        }
        if (status === 'suspended' && !reason?.trim()) {
            throw new common_1.BadRequestException({ code: 'VALIDATION_FAILED', message: 'A reason is required to suspend a workspace.' });
        }
        const days = (n) => new Date(Date.now() + n * 86_400_000);
        const ends = endsAt ? new Date(endsAt) : null;
        const patch = { status };
        if (status === 'trial')
            patch.trial_ends_at = ends ?? days(14);
        if (status === 'grace')
            patch.grace_ends_at = ends ?? days(3);
        if (status === 'paused')
            Object.assign(patch, { paused_at: new Date(), pause_reason: reason ?? 'payment_due' });
        if (status === 'suspended')
            Object.assign(patch, { suspended_at: new Date(), suspended_reason: reason.trim() });
        if (status === 'active') {
            Object.assign(patch, { grace_ends_at: null, paused_at: null, pause_reason: null, suspended_at: null, suspended_reason: null });
        }
        const cols = Object.keys(patch);
        await this.tenantDb.runInSchema('public', async (m) => {
            await m.query(`UPDATE public.tenants SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [tenantId, ...cols.map((c) => patch[c])]);
            await m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.status_changed', 'tenant', $1, $1, $2)`, [tenantId, JSON.stringify({ from: tenant.status, to: status, reason: reason ?? null, endsAt: endsAt ?? null, by: opts.by })]);
        });
        if (tenant.status !== status) {
            await this.logForCustomer(tenant.schema_name, 'workspace.status_changed', { status: tenant.status }, { status }, reason || endsAt ? { reason: reason ?? null, ends_at: endsAt ?? null } : undefined);
        }
        return { id: tenantId, status };
    }
    async setLimits(tenantId, dto, by) {
        const [before] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT id, schema_name, max_users, storage_gb, features FROM public.tenants WHERE id = $1 AND deleted_at IS NULL`, [tenantId]));
        if (!before)
            throw new common_1.NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
        const next = {
            max_users: dto.maxUsers !== undefined ? dto.maxUsers : before.max_users,
            storage_gb: dto.storageGb !== undefined ? dto.storageGb : before.storage_gb,
            features: dto.features !== undefined ? dto.features : before.features,
        };
        await this.tenantDb.runInSchema('public', async (m) => {
            await m.query(`UPDATE public.tenants SET max_users = $2, storage_gb = $3, features = $4, updated_at = now() WHERE id = $1`, [tenantId, next.max_users, next.storage_gb, JSON.stringify(next.features ?? {})]);
            await m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.limits_changed', 'tenant', $1, $1, $2)`, [
                tenantId,
                JSON.stringify({ before: { maxUsers: before.max_users, storageGb: before.storage_gb, features: before.features }, after: next, by }),
            ]);
        });
        const was = { max_users: before.max_users, storage_gb: before.storage_gb, features: before.features ?? {} };
        const now = { max_users: next.max_users, storage_gb: next.storage_gb, features: next.features ?? {} };
        const keys = Object.keys(now).filter((k) => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
        if (keys.length) {
            await this.logForCustomer(before.schema_name, 'workspace.limits_changed', Object.fromEntries(keys.map((k) => [k, was[k]])), Object.fromEntries(keys.map((k) => [k, now[k]])));
        }
        return { id: tenantId, maxUsers: next.max_users, storageGb: next.storage_gb, features: next.features ?? {} };
    }
};
exports.WorkspaceControlService = WorkspaceControlService;
exports.WorkspaceControlService = WorkspaceControlService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService])
], WorkspaceControlService);
//# sourceMappingURL=workspace-control.service.js.map