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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspaceStatusController = void 0;
const workspace_limits_service_1 = require("./workspace-limits.service");
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const typeorm_1 = require("typeorm");
const internal_signing_1 = require("../../common/internal-signing");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const identity_service_1 = require("../../database/identity/identity.service");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const user_entity_1 = require("../../entities/tenant/user.entity");
const swagger_1 = require("@nestjs/swagger");
const typeorm_2 = require("@nestjs/typeorm");
const typeorm_3 = require("typeorm");
const async_context_1 = require("../../common/context/async-context");
const single_workspace_1 = require("../../common/single-workspace");
const allow_without_password_change_decorator_1 = require("../../common/decorators/allow-without-password-change.decorator");
const allow_without_two_factor_decorator_1 = require("../../common/decorators/allow-without-two-factor.decorator");
const workspace_status_1 = require("../../common/workspace-status");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
let WorkspaceStatusController = class WorkspaceStatusController {
    tenants;
    limits;
    tenantDb;
    identities;
    constructor(tenants, limits, tenantDb, identities) {
        this.tenants = tenants;
        this.limits = limits;
        this.tenantDb = tenantDb;
        this.identities = identities;
    }
    async get() {
        const tenant = await this.tenants.findOne({ where: { id: (0, async_context_1.getContext)().tenantId } });
        if (!tenant)
            throw new common_1.NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
        const status = (0, workspace_status_1.effectiveStatus)(tenant);
        const pausedAt = tenant.pausedAt ?? (status === 'paused' ? (tenant.expiresAt ?? null) : null);
        return {
            status,
            trialEndsAt: tenant.trialEndsAt,
            graceEndsAt: tenant.graceEndsAt,
            pausedAt,
            pauseReason: tenant.pauseReason,
            deletesAt: pausedAt ? new Date(pausedAt.getTime() + (0, workspace_status_1.dataRetentionDays)() * 86_400_000) : null,
            billingUrl: (0, single_workspace_1.singleWorkspace)() ? null : (0, workspace_status_1.billingUrl)(),
            usage: await this.limits.usage(),
            features: tenant.features ?? {},
        };
    }
    async billingLink(me) {
        if (!me.roles.some((r) => workspace_status_1.WORKSPACE_ADMIN_ROLES.includes(r))) {
            throw new common_1.ForbiddenException({ code: 'FORBIDDEN', message: 'Only workspace admins manage plans.' });
        }
        const [key] = [...(0, internal_signing_1.parseKeys)(process.env.INTERNAL_KEYS_TO_MARKETING).entries()];
        if (!key)
            return { url: (0, workspace_status_1.billingUrl)(), signedIn: false };
        const user = await this.tenantDb.withRepo(user_entity_1.User, (r) => r.findOne({ where: { id: me.sub, deletedAt: (0, typeorm_1.IsNull)() } }));
        const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
        if (!identity)
            throw new common_1.NotFoundException({ code: 'USER_NOT_FOUND', message: 'Please sign in again.' });
        const token = (0, internal_signing_1.signJumpToken)(key[0], key[1], {
            w: me.tenant_id,
            e: identity.emailUnproven ? '' : identity.email,
            i: identity.id,
            x: Math.floor(Date.now() / 1000) + 30,
            n: (0, crypto_1.randomUUID)(),
        });
        const portal = (process.env.PORTAL_BASE_URL || 'https://account.elevityhub.com').replace(/\/+$/, '');
        return { url: `${portal}/auth/lms?t=${encodeURIComponent(token)}`, signedIn: true };
    }
};
exports.WorkspaceStatusController = WorkspaceStatusController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'Workspace status, dates, usage against limits and feature flags' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], WorkspaceStatusController.prototype, "get", null);
__decorate([
    (0, common_1.Post)('billing-link'),
    (0, common_1.UseGuards)(single_workspace_1.MultiWorkspaceOnlyGuard),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'One-time signed link to the customer portal (workspace admins)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], WorkspaceStatusController.prototype, "billingLink", null);
exports.WorkspaceStatusController = WorkspaceStatusController = __decorate([
    (0, swagger_1.ApiTags)('workspace'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('workspace-status'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, workspace_status_1.AllowWhenPaused)(),
    (0, allow_without_two_factor_decorator_1.AllowWithoutTwoFactor)(),
    (0, allow_without_password_change_decorator_1.AllowWithoutPasswordChange)(),
    __param(0, (0, typeorm_2.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [typeorm_3.Repository,
        workspace_limits_service_1.WorkspaceLimitsService,
        tenant_data_source_factory_1.TenantDataSourceService,
        identity_service_1.IdentityService])
], WorkspaceStatusController);
//# sourceMappingURL=workspace-status.controller.js.map