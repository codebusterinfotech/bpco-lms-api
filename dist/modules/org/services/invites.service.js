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
exports.InvitesService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const user_role_entity_1 = require("../../../entities/tenant/user-role.entity");
const invite_token_entity_1 = require("../../../entities/tenant/invite-token.entity");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const user_directory_entity_1 = require("../../../entities/public/user-directory.entity");
const audit_service_1 = require("../../../common/services/audit.service");
const token_service_1 = require("../../auth/services/token.service");
const password_service_1 = require("../../auth/services/password.service");
const auth_service_1 = require("../../auth/services/auth.service");
const identity_service_1 = require("../../../database/identity/identity.service");
let InvitesService = class InvitesService {
    tenantDb;
    tokens;
    passwords;
    audit;
    auth;
    identities;
    constructor(tenantDb, tokens, passwords, audit, auth, identities) {
        this.tenantDb = tenantDb;
        this.tokens = tokens;
        this.passwords = passwords;
        this.audit = audit;
        this.auth = auth;
        this.identities = identities;
    }
    async validate(token) {
        return this.tenantDb.runInTenant(async (m) => {
            const row = await this.resolveToken(m, token);
            const user = await m.getRepository(user_entity_1.User).findOne({ where: { id: row.userId } });
            const tenant = await m.getRepository(tenant_entity_1.Tenant).findOne({
                where: { id: (0, async_context_1.getContext)().tenantId ?? '' },
                select: { id: true, name: true, subdomain: true, primaryColor: true },
            });
            const roles = await m
                .getRepository(user_role_entity_1.UserRole)
                .find({ where: { userId: row.userId }, select: { role: true } });
            const inviter = row.createdBy
                ? await m
                    .getRepository(user_entity_1.User)
                    .findOne({ where: { id: row.createdBy }, select: { id: true, name: true } })
                : null;
            const identity = user?.identityId ? await this.identities.findById(user.identityId, m) : null;
            return {
                invite: {
                    email: user?.email ?? '',
                    userName: user?.name ?? '',
                    expiresAt: new Date(row.expiresAt).toISOString(),
                    invitedBy: { name: inviter?.name ?? '' },
                    rolesToAssign: roles.map((r) => r.role),
                    existingAccount: !!identity?.passwordHash,
                },
                tenant: {
                    name: tenant?.name ?? '',
                    subdomain: tenant?.subdomain ?? '',
                    primaryColor: tenant?.primaryColor ?? null,
                },
            };
        });
    }
    async accept(token, dto, req, res) {
        const userId = await this.tenantDb.runInTenant(async (m) => {
            const row = await this.resolveToken(m, token);
            const member = await m.getRepository(user_entity_1.User).findOne({ where: { id: row.userId } });
            const identity = member?.identityId ? await this.identities.findById(member.identityId, m) : null;
            if (!member || !identity) {
                throw new common_1.BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
            }
            if (identity.passwordHash) {
                const ok = await this.passwords.compare(dto.password, identity.passwordHash);
                if (!ok) {
                    throw new common_1.UnauthorizedException({
                        code: 'INVITE_PASSWORD_WRONG',
                        message: 'You already have an ElevityHub login. Enter that password to accept.',
                    });
                }
            }
            else {
                await this.identities.update(identity.id, {
                    passwordHash: await this.passwords.hash(dto.password),
                    passwordChangedAt: new Date(),
                    emailUnproven: false,
                });
            }
            await m.getRepository(user_entity_1.User).update(row.userId, {
                ...(dto.name ? { name: dto.name } : {}),
                status: 'active',
                inviteAcceptedAt: new Date(),
            });
            await m
                .getRepository(user_directory_entity_1.UserDirectory)
                .update({ tenantId: (0, async_context_1.ctxTenantId)(), tenantUserId: row.userId }, { status: 'active' });
            await m.getRepository(invite_token_entity_1.InviteToken).update(row.id, { usedAt: new Date() });
            await this.audit.logWith(m, {
                action: 'user.invite_accepted',
                category: 'user',
                entityType: 'user',
                entityId: row.userId,
            });
            return row.userId;
        });
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: userId, deletedAt: (0, typeorm_1.IsNull)() } }));
        return this.auth.issueAuthOrChallengeFor(user, req, res, 'password', true, { joiningByInvite: true });
    }
    async resolveToken(m, raw) {
        const lookup = this.tokens.hashToken(raw);
        const row = await m.getRepository(invite_token_entity_1.InviteToken).findOne({
            where: { tokenLookupHash: lookup },
        });
        if (!row) {
            throw new common_1.BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
        }
        const ok = await this.passwords.compare(raw, row.tokenHash);
        if (!ok) {
            throw new common_1.BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
        }
        if (row.usedAt) {
            throw new common_1.GoneException({ code: 'INVITE_TOKEN_USED', message: 'This invite has already been accepted.' });
        }
        if (row.invalidatedAt) {
            throw new common_1.GoneException({ code: 'INVITE_TOKEN_INVALIDATED', message: 'This invite link was superseded by a newer one.' });
        }
        if (row.expiresAt < new Date()) {
            throw new common_1.GoneException({ code: 'INVITE_TOKEN_EXPIRED', message: 'This invite link has expired.' });
        }
        const member = await m.getRepository(user_entity_1.User).findOne({ where: { id: row.userId }, select: { id: true, status: true, deletedAt: true } });
        if (!member || member.deletedAt || member.status !== 'pending_invite') {
            throw new common_1.BadRequestException({ code: 'INVITE_TOKEN_INVALID', message: 'This invite link is invalid.' });
        }
        return row;
    }
};
exports.InvitesService = InvitesService;
exports.InvitesService = InvitesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        token_service_1.TokenService,
        password_service_1.PasswordService,
        audit_service_1.AuditService,
        auth_service_1.AuthService,
        identity_service_1.IdentityService])
], InvitesService);
//# sourceMappingURL=invites.service.js.map