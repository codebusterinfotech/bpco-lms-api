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
var InternalWorkspacesService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.InternalWorkspacesService = void 0;
exports.deletedPurgeDays = deletedPurgeDays;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const workspace_names_1 = require("../../common/workspace-names");
const redis_service_1 = require("../../common/services/redis.service");
const tenant_url_1 = require("../../common/tenant-url");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const tenant_provisioning_service_1 = require("../../database/provisioning/tenant-provisioning.service");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const auth_constants_1 = require("../auth/auth.constants");
const workspace_control_service_1 = require("../workspace/workspace-control.service");
const workspace_limits_service_1 = require("../workspace/workspace-limits.service");
const audit_service_1 = require("../../common/services/audit.service");
const brand_1 = require("../../common/brand");
const GB = 1024 ** 3;
function deletedPurgeDays() {
    const n = Number(process.env.DELETED_PURGE_DAYS);
    return Number.isFinite(n) && n >= 0 ? n : 7;
}
let InternalWorkspacesService = InternalWorkspacesService_1 = class InternalWorkspacesService {
    tenantDb;
    provisioning;
    control;
    limits;
    redis;
    changes;
    logger = new common_1.Logger(InternalWorkspacesService_1.name);
    constructor(tenantDb, provisioning, control, limits, redis, changes) {
        this.tenantDb = tenantDb;
        this.provisioning = provisioning;
        this.control = control;
        this.limits = limits;
        this.redis = redis;
        this.changes = changes;
    }
    async logForCustomer(schema, action, details) {
        await this.changes.logInSchema(schema, {
            action,
            category: 'org',
            entityType: 'workspace',
            entityLabel: 'Workspace',
            actorLabel: (0, brand_1.displayName)(),
            actorRole: 'elevityhub',
            details,
        });
    }
    checkName(name) {
        return this.tenantDb.runInSchema('public', (m) => (0, workspace_names_1.checkWorkspaceName)(m, name));
    }
    async create(input, by) {
        const name = input.name.trim().toLowerCase();
        const existing = await this.findByOrder(input.orderId);
        if (existing)
            return { ...(await this.sameOrder(existing, name)), created: false };
        try {
            const tenant = await this.provisioning.provision({
                subdomain: name,
                name: input.displayName,
                kind: 'paid',
                orderId: input.orderId,
                status: input.kind === 'trial' ? 'trial' : 'active',
                trialEndsAt: input.kind === 'trial' && input.trialEndsAt ? new Date(input.trialEndsAt) : null,
                limits: input.limits,
                firstAdminEmail: input.admin.email,
                firstAdminName: input.admin.name,
                firstAdminPasswordHash: input.admin.passwordHash ?? null,
            });
            await this.audit('tenant.created', tenant.id, { orderId: input.orderId, kind: input.kind, limits: input.limits, by });
            await this.logForCustomer(tenant.schemaName, 'workspace.created', { plan: input.kind });
            return { ...(await this.summary(tenant.id, tenant.subdomain, tenant.status, tenant.schemaName)), created: true };
        }
        catch (err) {
            if (err.code === '23505') {
                const winner = await this.findByOrder(input.orderId);
                if (winner)
                    return { ...(await this.sameOrder(winner, name)), created: false };
            }
            throw err;
        }
    }
    setStatus(id, status, reason, endsAt, by) {
        return this.control.setStatus(id, status, { reason, endsAt, by });
    }
    setLimits(id, limits, by) {
        return this.control.setLimits(id, limits, by);
    }
    async remove(id, by) {
        const t = await this.findById(id);
        if (!t)
            throw this.notFound();
        if (t.deleted_at && t.purge_after)
            return { id, status: 'deleted', purgeAfter: t.purge_after };
        const purgeAfter = new Date(Date.now() + deletedPurgeDays() * 86_400_000);
        await this.tenantDb.runInSchema('public', async (m) => {
            await m.query(`UPDATE public.tenants SET status = 'deleted', deleted_at = now(), purge_after = $2, updated_at = now() WHERE id = $1`, [id, purgeAfter]);
            await m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.deleted', 'tenant', $1, $1, $2)`, [id, JSON.stringify({ from: t.status, purgeAfter, by })]);
        });
        await this.logForCustomer(t.schema_name, 'workspace.deleted', { data_removed_after: purgeAfter.toISOString() });
        return { id, status: 'deleted', purgeAfter };
    }
    async usage(id) {
        const t = await this.liveTenant(id);
        const { users, bytes } = await this.tenantDb.runInSchema(t.schema_name, async (m) => ({
            users: await this.limits.usersUsed(m),
            bytes: await this.limits.storageUsed(m),
        }));
        return {
            workspaceId: t.id,
            status: t.status,
            users: { used: users, max: t.max_users },
            storage: { usedBytes: bytes, maxBytes: t.storage_gb ? t.storage_gb * GB : null },
            features: t.features ?? {},
        };
    }
    async loginToken(id, email) {
        const t = await this.liveTenant(id);
        if (t.status === 'suspended') {
            throw new common_1.ConflictException({ code: 'TENANT_SUSPENDED', message: 'This workspace is suspended.' });
        }
        const params = [];
        let where = '';
        if (email) {
            params.push((0, email_crypto_1.emailHash)((0, email_crypto_1.normalizeEmail)(email)));
            where = `AND u.email_hash = $1`;
        }
        const [admin] = await this.tenantDb.runInSchema(t.schema_name, (m) => m.query(`SELECT u.id, i.email_unproven FROM users u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
           LEFT JOIN public.identities i ON i.id = u.identity_id
          WHERE u.deleted_at IS NULL AND u.status = 'active' ${where}
          ORDER BY u.created_at ASC LIMIT 1`, params));
        if (!admin) {
            throw new common_1.NotFoundException({ code: 'ADMIN_NOT_FOUND', message: 'No active admin with this email in the workspace.' });
        }
        if (admin.email_unproven) {
            throw new common_1.ConflictException({ code: 'ADMIN_EMAIL_UNPROVEN', message: 'This admin login has an email that is not proven yet.' });
        }
        const token = (0, crypto_1.randomBytes)(48).toString('hex');
        await this.redis.setEx(auth_constants_1.EXCHANGE_KEY_PREFIX + token, JSON.stringify({ userId: admin.id, tenantId: t.id, keep: true, via: 'portal' }), auth_constants_1.EXCHANGE_TTL_SEC);
        return { url: (0, tenant_url_1.workspaceUrlFromCentral)(t.subdomain, `/auth/callback?exchange=${token}`), expiresInSec: auth_constants_1.EXCHANGE_TTL_SEC };
    }
    sameOrder(t, name) {
        if (t.subdomain !== name) {
            throw new common_1.ConflictException({
                code: 'ORDER_ID_REUSED',
                message: 'This order already created a workspace with another name.',
                details: { workspaceId: t.id, subdomain: t.subdomain },
            });
        }
        return this.summary(t.id, t.subdomain, t.status, t.schema_name);
    }
    async summary(id, subdomain, status, schema) {
        const [owner] = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT u.identity_id FROM users u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
          ORDER BY u.created_at ASC LIMIT 1`));
        return { workspaceId: id, subdomain, status, adminUrl: (0, tenant_url_1.tenantUrl)(subdomain, '/admin'), ownerIdentityId: owner?.identity_id ?? null };
    }
    async findByOrder(orderId) {
        const [row] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT * FROM public.tenants WHERE order_id = $1`, [orderId]));
        return row ?? null;
    }
    async schemaOf(id) {
        const t = await this.findById(id);
        if (!t)
            throw this.notFound();
        const [exists] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [t.schema_name]));
        if (!exists)
            throw this.notFound();
        return t.schema_name;
    }
    async findById(id) {
        const [row] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT * FROM public.tenants WHERE id = $1`, [id]));
        return row ?? null;
    }
    async liveTenant(id) {
        const t = await this.findById(id);
        if (!t || t.deleted_at || t.status === 'deleted')
            throw this.notFound();
        return t;
    }
    notFound() {
        return new common_1.NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
    }
    async audit(action, tenantId, details) {
        await this.tenantDb.runInSchema('public', (m) => m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ($1, 'tenant', $2, $2, $3)`, [action, tenantId, JSON.stringify(details)]));
    }
};
exports.InternalWorkspacesService = InternalWorkspacesService;
exports.InternalWorkspacesService = InternalWorkspacesService = InternalWorkspacesService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        tenant_provisioning_service_1.TenantProvisioningService,
        workspace_control_service_1.WorkspaceControlService,
        workspace_limits_service_1.WorkspaceLimitsService,
        redis_service_1.RedisService,
        audit_service_1.AuditService])
], InternalWorkspacesService);
//# sourceMappingURL=internal-workspaces.service.js.map