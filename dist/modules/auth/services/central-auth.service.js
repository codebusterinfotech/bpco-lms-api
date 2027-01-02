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
exports.CentralAuthService = void 0;
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const workspace_status_1 = require("../../../common/workspace-status");
const mail_service_1 = require("../../../common/services/mail.service");
const tenant_url_1 = require("../../../common/tenant-url");
const lockout_notice_1 = require("../lockout-notice");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const identity_service_1 = require("../../../database/identity/identity.service");
const password_service_1 = require("./password.service");
const token_service_1 = require("./token.service");
const redis_service_1 = require("../../../common/services/redis.service");
const captcha_service_1 = require("./captcha.service");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const sign_in_reason_1 = require("../sign-in-reason");
const auth_constants_1 = require("../auth.constants");
let CentralAuthService = class CentralAuthService {
    identities;
    passwords;
    tokens;
    redis;
    captcha;
    mail;
    tenantDb;
    tenantRepo;
    signInEvents;
    constructor(identities, passwords, tokens, redis, captcha, mail, tenantDb, tenantRepo, signInEvents) {
        this.identities = identities;
        this.passwords = passwords;
        this.tokens = tokens;
        this.redis = redis;
        this.captcha = captcha;
        this.mail = mail;
        this.tenantDb = tenantDb;
        this.tenantRepo = tenantRepo;
        this.signInEvents = signInEvents;
    }
    async centralLogin(email, password, ip = '127.0.0.1', captchaToken, keepSignedIn = true) {
        const normEmail = email.toLowerCase();
        const generic = new common_1.UnauthorizedException({
            code: 'AUTH_INVALID_CREDENTIALS',
            message: 'Invalid email or password. If you usually sign in with Google, use Continue with Google.',
        });
        try {
            await this.captcha.assertPassed(normEmail, ip, captchaToken);
        }
        catch (err) {
            if ((0, sign_in_reason_1.signInFailReason)(err) === 'captcha') {
                void this.identities
                    .findByEmail(normEmail)
                    .then((who) => this.recordFailed(who, normEmail, 'captcha'))
                    .catch(() => undefined);
            }
            throw err;
        }
        const identity = await this.identities.findByEmail(normEmail);
        if (!identity || !identity.passwordHash) {
            await this.recordFailed(identity, normEmail, identity ? 'wrong_auth_method' : 'no_user');
            await this.captcha.recordFailure(normEmail, ip);
            throw generic;
        }
        if (this.identities.isLocked(identity)) {
            await this.recordFailed(identity, normEmail, 'locked');
            throw new common_1.ForbiddenException({
                code: 'AUTH_ACCOUNT_LOCKED',
                message: 'Your account is locked. Contact your administrator.',
                details: { lockedUntil: identity.lockedUntil.toISOString(), lockReason: 'failed_logins' },
            });
        }
        if (!(await this.passwords.compare(password, identity.passwordHash))) {
            await this.recordFailed(identity, normEmail, 'wrong_password', { attemptNo: (0, sign_in_reason_1.nextAttemptNo)(identity) });
            if (await this.identities.recordFailedPassword(identity.id)) {
                await this.record(identity, { event: 'account_locked', result: 'success', email: normEmail });
                await (0, lockout_notice_1.sendLockoutNotice)(this.mail, identity.email);
            }
            await this.captcha.recordFailure(normEmail, ip);
            throw generic;
        }
        if (identity.status === 'disabled') {
            await this.recordFailed(identity, normEmail, 'locked');
            throw new common_1.ForbiddenException({
                code: 'AUTH_ACCOUNT_DISABLED',
                message: 'This account has been disabled. Contact support.',
            });
        }
        const open = await this.openWorkspaces(identity.id);
        const matches = open.matches.filter((m) => m.tenant.authMode !== 'google_only');
        const blocked = open.blocked;
        if (!matches.length && open.matches.length) {
            await this.captcha.clearFailures(normEmail, ip);
            await this.recordFailed(identity, normEmail, 'wrong_auth_method');
            throw new common_1.ForbiddenException({
                code: 'AUTH_GOOGLE_REQUIRED',
                message: 'Your company uses Google sign-in. Use "Continue with Google".',
            });
        }
        if (matches.length === 0) {
            await this.recordNoWorkspace(identity, normEmail);
            await this.captcha.recordFailure(normEmail, ip);
            if (blocked)
                throw new common_1.ForbiddenException((0, workspace_status_1.workspaceBlock)(blocked === 'TENANT_PAUSED' ? 'paused' : 'suspended', []));
            throw generic;
        }
        await this.captcha.clearFailures(normEmail, ip);
        const last = matches.length > 1 ? matches.find((m) => m.tenant.id === identity.lastTenantId) : undefined;
        if (matches.length === 1 || last) {
            const { tenant, userId, status } = last ?? matches[0];
            return {
                multiTenant: false,
                exchangeToken: await this.createExchangeToken({
                    userId,
                    tenantId: tenant.id,
                    keep: keepSignedIn,
                    via: 'central',
                }),
                subdomain: tenant.subdomain,
                tenantName: tenant.name,
                tenantLogoUrl: tenant.logoUrl,
                status,
            };
        }
        const pickerToken = await this.createPickerToken(matches.map((m) => ({ tenantId: m.tenant.id, userId: m.userId, keep: keepSignedIn, via: 'central' })));
        return {
            multiTenant: true,
            pickerToken,
            tenants: matches.map((m) => ({
                tenantId: m.tenant.id,
                subdomain: m.tenant.subdomain,
                tenantName: m.tenant.name,
                tenantLogoUrl: m.tenant.logoUrl,
                primaryColor: m.tenant.primaryColor,
                status: m.status,
            })),
        };
    }
    async openWorkspaces(identityId) {
        const matches = [];
        let blocked = null;
        for (const mem of await this.identities.memberships(identityId)) {
            if (mem.membershipStatus !== 'active')
                continue;
            const tenant = await this.tenantRepo.findOne({ where: { id: mem.tenantId } });
            if (!tenant || tenant.deletedAt)
                continue;
            const status = (0, workspace_status_1.effectiveStatus)(tenant);
            if (status === 'deleted')
                continue;
            const roles = await this.tenantDb.runInSchema(tenant.schemaName, (m) => m.query(`SELECT role FROM user_roles WHERE user_id = $1`, [mem.tenantUserId]));
            const block = (0, workspace_status_1.workspaceBlock)(status, roles.map((r) => r.role));
            if (block) {
                if (block.code === 'TENANT_PAUSED' || !blocked)
                    blocked = block.code;
                continue;
            }
            matches.push({ tenant, userId: mem.tenantUserId, status });
        }
        return { matches, blocked };
    }
    async enterAfterGoogle(identity, fromSubdomain, keep) {
        const { matches, blocked } = await this.openWorkspaces(identity.id);
        const fail = (code) => Object.assign(new Error(code), { signInCode: code });
        if (fromSubdomain) {
            const here = matches.find((m) => m.tenant.subdomain === fromSubdomain);
            if (!here) {
                const tenant = await this.tenantRepo.findOne({ where: { subdomain: fromSubdomain } });
                const member = tenant && (await this.identities.memberships(identity.id)).some((m) => m.tenantId === tenant.id);
                if (!member)
                    throw fail('AUTH_GOOGLE_EMAIL_NOT_FOUND');
                throw fail((0, workspace_status_1.effectiveStatus)(tenant) === 'suspended' ? 'TENANT_SUSPENDED' : 'TENANT_PAUSED');
            }
            if (here.tenant.authMode === 'password_only')
                throw fail('AUTH_PASSWORD_REQUIRED');
            return {
                subdomain: here.tenant.subdomain,
                exchangeToken: await this.createExchangeToken({ userId: here.userId, tenantId: here.tenant.id, keep, method: 'google', via: 'workspace' }),
            };
        }
        const allowed = matches.filter((m) => m.tenant.authMode !== 'password_only');
        if (!allowed.length) {
            if (matches.length)
                throw fail('AUTH_PASSWORD_REQUIRED');
            throw fail(blocked ?? 'AUTH_GOOGLE_EMAIL_NOT_FOUND');
        }
        const last = allowed.find((m) => m.tenant.id === identity.lastTenantId);
        if (allowed.length === 1 || last) {
            const { tenant, userId } = last ?? allowed[0];
            return {
                subdomain: tenant.subdomain,
                exchangeToken: await this.createExchangeToken({ userId, tenantId: tenant.id, keep, method: 'google', via: 'central' }),
            };
        }
        return {
            pickerToken: await this.createPickerToken(allowed.map((m) => ({ tenantId: m.tenant.id, userId: m.userId, keep, method: 'google', via: 'central' }))),
        };
    }
    async pickerOptions(pickerToken) {
        const raw = await this.redis.get(auth_constants_1.PICKER_KEY_PREFIX + pickerToken);
        if (!raw) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_PICKER_TOKEN_INVALID',
                message: 'Your workspace selection expired. Please sign in again.',
            });
        }
        const candidates = JSON.parse(raw);
        const tenants = [];
        for (const c of candidates) {
            const t = await this.tenantRepo.findOne({ where: { id: c.tenantId } });
            if (!t)
                continue;
            tenants.push({
                tenantId: t.id,
                subdomain: t.subdomain,
                tenantName: t.name,
                tenantLogoUrl: t.logoUrl,
                primaryColor: t.primaryColor,
                status: (0, workspace_status_1.effectiveStatus)(t),
            });
        }
        return { tenants };
    }
    async myWorkspaces(tenantUserId, tenantId) {
        const identityId = await this.identityOfMember(tenantUserId, tenantId);
        const { matches } = await this.openWorkspaces(identityId);
        return {
            workspaces: matches.map((m) => ({
                tenantId: m.tenant.id,
                subdomain: m.tenant.subdomain,
                tenantName: m.tenant.name,
                tenantLogoUrl: m.tenant.logoUrl,
                primaryColor: m.tenant.primaryColor,
                status: m.status,
                current: m.tenant.id === tenantId,
            })),
        };
    }
    async switchWorkspace(tenantUserId, tenantId, targetTenantId, keep, method) {
        const identityId = await this.identityOfMember(tenantUserId, tenantId);
        const { matches } = await this.openWorkspaces(identityId);
        const target = matches.find((m) => m.tenant.id === targetTenantId);
        if (!target || targetTenantId === tenantId) {
            throw new common_1.NotFoundException({
                code: 'RESOURCE_NOT_FOUND',
                message: 'That workspace is not available to you.',
            });
        }
        const token = await this.createExchangeToken({ userId: target.userId, tenantId: target.tenant.id, keep, method, via: 'switch' });
        return {
            url: (0, tenant_url_1.tenantUrl)(target.tenant.subdomain, `/auth/callback?exchange=${encodeURIComponent(token)}`),
            exchangeToken: token,
            subdomain: target.tenant.subdomain,
            tenantName: target.tenant.name,
        };
    }
    async identityOfMember(tenantUserId, tenantId) {
        const [row] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT identity_id FROM public.user_directory WHERE tenant_id = $1 AND tenant_user_id = $2`, [tenantId, tenantUserId]));
        if (!row?.identity_id)
            throw new common_1.UnauthorizedException({ code: 'AUTH_UNAUTHENTICATED', message: 'Please sign in again.' });
        return row.identity_id;
    }
    async workspacePicker(pickerToken, tenantId) {
        const raw = await this.redis.getDel(auth_constants_1.PICKER_KEY_PREFIX + pickerToken);
        if (!raw) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_PICKER_TOKEN_INVALID',
                message: 'Your workspace selection expired. Please log in again.',
            });
        }
        const candidates = JSON.parse(raw);
        const chosen = candidates.find((c) => c.tenantId === tenantId);
        if (!chosen) {
            throw new common_1.NotFoundException({
                code: 'RESOURCE_NOT_FOUND',
                message: 'That workspace is not available for this sign-in.',
            });
        }
        const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
        if (!tenant) {
            throw new common_1.NotFoundException({
                code: 'RESOURCE_NOT_FOUND',
                message: 'Workspace not found.',
            });
        }
        return {
            exchangeToken: await this.createExchangeToken({
                userId: chosen.userId,
                tenantId,
                keep: chosen.keep,
                method: chosen.method,
                via: chosen.via,
            }),
            subdomain: tenant.subdomain,
        };
    }
    recordFailed(identity, email, reason, extra = {}) {
        return this.record(identity, { ...extra, event: 'sign_in', result: 'failed', reason, email });
    }
    record(identity, entry) {
        return (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity?.id ?? null, { method: 'password', source: 'central', ...entry });
    }
    async recordNoWorkspace(identity, email) {
        try {
            for (const mem of await this.identities.memberships(identity.id)) {
                const reason = mem.membershipStatus === 'pending_invite' ? 'invite_pending' : mem.membershipStatus === 'active' ? 'workspace_blocked' : 'deactivated';
                await this.signInEvents.record({ event: 'sign_in', result: 'failed', reason, method: 'password', source: 'central', email, userId: mem.tenantUserId }, mem.schemaName);
            }
        }
        catch {
        }
    }
    async createExchangeToken(payload) {
        const token = this.tokens.newRefreshToken();
        await this.redis.setEx(auth_constants_1.EXCHANGE_KEY_PREFIX + token, JSON.stringify(payload), auth_constants_1.EXCHANGE_TTL_SEC);
        return token;
    }
    async createPickerToken(candidates) {
        const token = this.tokens.newRefreshToken();
        await this.redis.setEx(auth_constants_1.PICKER_KEY_PREFIX + token, JSON.stringify(candidates), auth_constants_1.PICKER_TTL_SEC);
        return token;
    }
};
exports.CentralAuthService = CentralAuthService;
exports.CentralAuthService = CentralAuthService = __decorate([
    (0, common_1.Injectable)(),
    __param(7, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [identity_service_1.IdentityService,
        password_service_1.PasswordService,
        token_service_1.TokenService,
        redis_service_1.RedisService,
        captcha_service_1.CaptchaService,
        mail_service_1.MailService,
        tenant_data_source_factory_1.TenantDataSourceService,
        typeorm_2.Repository,
        sign_in_event_service_1.SignInEventService])
], CentralAuthService);
//# sourceMappingURL=central-auth.service.js.map