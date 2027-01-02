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
exports.SsoService = void 0;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../common/context/async-context");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const audit_service_1 = require("../../common/services/audit.service");
const redis_service_1 = require("../../common/services/redis.service");
const sso_1 = require("../../common/sso");
const sso_token_1 = require("../../common/sso-token");
const tenant_url_1 = require("../../common/tenant-url");
const workspace_status_1 = require("../../common/workspace-status");
const identity_service_1 = require("../../database/identity/identity.service");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const user_directory_entity_1 = require("../../entities/public/user-directory.entity");
const invite_token_entity_1 = require("../../entities/tenant/invite-token.entity");
const user_role_entity_1 = require("../../entities/tenant/user-role.entity");
const user_entity_1 = require("../../entities/tenant/user.entity");
const auth_constants_1 = require("../auth/auth.constants");
let SsoService = class SsoService {
    tenantDb;
    identities;
    redis;
    audit;
    constructor(tenantDb, identities, redis, audit) {
        this.tenantDb = tenantDb;
        this.identities = identities;
        this.redis = redis;
        this.audit = audit;
    }
    async loginLink(email) {
        this.assertWorkspace();
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { emailHash: (0, email_crypto_1.emailHash)((0, email_crypto_1.normalizeEmail)(email)), deletedAt: (0, typeorm_1.IsNull)() } }));
        return this.linkFor(user, 'No person with this email in the LMS. The LMS admin must add them first.');
    }
    async tokenLogin(token) {
        const key = (0, sso_1.ssoEncKey)();
        if (!key)
            throw new common_1.NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
        this.assertWorkspace();
        const { personNumber } = (0, sso_token_1.readSsoToken)(token, key, Math.floor(Date.now() / 1000));
        return this.linkForNumber(personNumber);
    }
    async linkForNumber(personNumber) {
        const people = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.createQueryBuilder('u').where('btrim(u.employee_id) = :n', { n: personNumber }).andWhere('u.deleted_at IS NULL').take(2).getMany());
        if (people.length > 1) {
            throw new common_1.ConflictException({
                code: 'SSO_USER_AMBIGUOUS',
                message: 'More than one person in the LMS has this Employee ID. The LMS admin must correct it.',
            });
        }
        return this.linkFor(people[0] ?? null, 'No person with this Employee ID in the LMS. The LMS admin must add them first.');
    }
    assertWorkspace() {
        const ctx = (0, async_context_1.getContext)();
        if (!ctx.tenantId || !ctx.subdomain) {
            throw new common_1.NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'No workspace found at this address.' });
        }
    }
    async linkFor(user, notFoundMessage) {
        const ctx = (0, async_context_1.getContext)();
        const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
        if (!user || !identity) {
            throw new common_1.NotFoundException({ code: 'SSO_USER_NOT_FOUND', message: notFoundMessage });
        }
        if (user.status === 'deactivated' || user.status === 'locked' || identity.status === 'disabled') {
            throw new common_1.ForbiddenException({ code: 'SSO_USER_BLOCKED', message: 'This person is switched off in the LMS.' });
        }
        const roles = (await this.tenantDb.withRepo(user_role_entity_1.UserRole, (repo) => repo.find({ where: { userId: user.id } }))).map((r) => r.role);
        if (roles.some((r) => sso_1.SSO_REFUSED_ROLES.includes(r)) || identity.totpEnabledAt) {
            throw new common_1.ForbiddenException({
                code: 'SSO_NOT_FOR_THIS_ACCOUNT',
                message: 'This account signs in on the LMS admin page with its own password.',
            });
        }
        (0, workspace_status_1.assertWorkspaceOpen)(roles);
        if (user.status === 'pending_invite')
            await this.activate(user);
        const token = (0, crypto_1.randomBytes)(48).toString('hex');
        const payload = { userId: user.id, tenantId: ctx.tenantId, keep: (0, sso_1.ssoKeepSignedIn)(), method: 'sso', via: 'sso' };
        await this.redis.setEx(auth_constants_1.EXCHANGE_KEY_PREFIX + token, JSON.stringify(payload), sso_1.SSO_LINK_TTL_SEC);
        return { url: (0, tenant_url_1.tenantUrl)(ctx.subdomain, `/auth/callback?exchange=${token}`), expiresInSec: sso_1.SSO_LINK_TTL_SEC };
    }
    async activate(user) {
        await this.tenantDb.runInTenant(async (m) => {
            await m.getRepository(user_entity_1.User).update(user.id, { status: 'active', inviteAcceptedAt: new Date() });
            await m.getRepository(user_directory_entity_1.UserDirectory).update({ tenantId: (0, async_context_1.ctxTenantId)(), tenantUserId: user.id }, { status: 'active' });
            await m
                .getRepository(invite_token_entity_1.InviteToken)
                .update({ userId: user.id, usedAt: (0, typeorm_1.IsNull)(), invalidatedAt: (0, typeorm_1.IsNull)() }, { invalidatedAt: new Date() });
            await this.audit.logWith(m, {
                action: 'user.activated_by_sso',
                category: 'user',
                entityType: 'user',
                entityId: user.id,
                entityLabel: user.name,
                details: { by: 'sso' },
            });
        });
    }
};
exports.SsoService = SsoService;
exports.SsoService = SsoService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        identity_service_1.IdentityService,
        redis_service_1.RedisService,
        audit_service_1.AuditService])
], SsoService);
//# sourceMappingURL=sso.service.js.map