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
var AuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const workspace_status_1 = require("../../../common/workspace-status");
const workspace_time_zone_1 = require("../../../common/workspace-time-zone");
const sign_in_method_1 = require("../../../common/sign-in-method");
const sso_1 = require("../../../common/sso");
const mail_templates_1 = require("../../../common/services/mail-templates");
const tenant_url_1 = require("../../../common/tenant-url");
const user_agent_1 = require("../../../common/user-agent");
const lockout_notice_1 = require("../lockout-notice");
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const user_role_entity_1 = require("../../../entities/tenant/user-role.entity");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const sign_in_reason_1 = require("../sign-in-reason");
const identity_service_1 = require("../../../database/identity/identity.service");
const password_service_1 = require("./password.service");
const token_service_1 = require("./token.service");
const session_service_1 = require("./session.service");
const cookies_1 = require("../cookies");
const redis_service_1 = require("../../../common/services/redis.service");
const auth_constants_1 = require("../auth.constants");
const email_crypto_1 = require("../../../common/crypto/email-crypto");
const mail_service_1 = require("../../../common/services/mail.service");
const mail_templates_2 = require("../../../common/services/mail-templates");
const captcha_service_1 = require("./captcha.service");
const tenant_url_2 = require("../../../common/tenant-url");
const two_factor_service_1 = require("./two-factor.service");
let AuthService = AuthService_1 = class AuthService {
    tenantDb;
    passwords;
    tokens;
    sessions;
    redis;
    captcha;
    twoFactor;
    mail;
    identities;
    signInEvents;
    logger = new common_1.Logger(AuthService_1.name);
    constructor(tenantDb, passwords, tokens, sessions, redis, captcha, twoFactor, mail, identities, signInEvents) {
        this.tenantDb = tenantDb;
        this.passwords = passwords;
        this.tokens = tokens;
        this.sessions = sessions;
        this.redis = redis;
        this.captcha = captcha;
        this.twoFactor = twoFactor;
        this.mail = mail;
        this.identities = identities;
        this.signInEvents = signInEvents;
    }
    async login(email, password, req, res, captchaToken, keepSignedIn = true) {
        const ctx = this.requireTenant();
        const normEmail = email.toLowerCase();
        const ip = req.ip || '127.0.0.1';
        const ua = req.headers['user-agent'] || null;
        const platform = this.platformOf(req);
        try {
            await this.captcha.assertPassed(normEmail, ip, captchaToken);
        }
        catch (err) {
            if ((0, sign_in_reason_1.signInFailReason)(err) === 'captcha')
                void this.recordEarlyRefusal(normEmail, ip, ua, 'captcha');
            throw err;
        }
        if (ctx.tenantAuthMode === 'google_only') {
            void this.recordEarlyRefusal(normEmail, ip, ua, 'wrong_auth_method');
            throw this.googleRequiredError();
        }
        const identity = await this.identities.findByEmail(normEmail);
        const user = identity ? await this.findUserByEmail(normEmail) : null;
        const invalid = () => new common_1.UnauthorizedException({ code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid email or password. If you usually sign in with Google, use Continue with Google.' });
        if (!identity || !user) {
            await this.recordFailed(normEmail, null, ip, ua, 'no_user');
            await this.captcha.recordFailure(normEmail, ip);
            throw invalid();
        }
        if (user.status === 'locked' || this.identities.isLocked(identity)) {
            await this.recordFailed(normEmail, user.id, ip, ua, 'locked');
            throw this.lockedError(user, identity);
        }
        if (!identity.passwordHash) {
            await this.recordFailed(normEmail, user.id, ip, ua, 'wrong_auth_method');
            await this.captcha.recordFailure(normEmail, ip);
            throw invalid();
        }
        const ok = await this.passwords.compare(password, identity.passwordHash);
        if (!ok) {
            await this.recordFailed(normEmail, user.id, ip, ua, 'wrong_password', (0, sign_in_reason_1.nextAttemptNo)(identity));
            if (await this.identities.recordFailedPassword(identity.id)) {
                await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity.id, { event: 'account_locked', result: 'success', method: 'password', source: 'workspace', email: normEmail, ip, userAgent: ua });
                await (0, lockout_notice_1.sendLockoutNotice)(this.mail, identity.email);
            }
            await this.captcha.recordFailure(normEmail, ip);
            throw invalid();
        }
        const via = { method: 'password', source: 'workspace' };
        const row = { ...via, userId: user.id, email: normEmail, ip, userAgent: ua };
        await this.refusing(row, () => {
            this.assertMembershipUsable(user);
            if (identity.status === 'disabled')
                throw this.disabledError();
        });
        await this.captcha.clearFailures(normEmail, ip);
        const openRoles = await this.rolesOf(user.id);
        await this.refusing(row, () => (0, workspace_status_1.assertWorkspaceOpen)(openRoles));
        if (await this.needsSecondFactor(identity, req)) {
            const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId, 'password', keepSignedIn, false, via);
            return { twoFactorRequired: true, ...challenge };
        }
        await this.identities.stampLogin(identity.id);
        await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.update(user.id, { lastLoginAt: new Date() }));
        const roles = await this.rolesOf(user.id);
        await this.issueSessionAndCookies(user.id, roles, ctx, platform, ip, ua, res, 'password', keepSignedIn, row);
        await this.noteDevice(user, roles, req, res);
        const isAdmin = roles.some((r) => ['tenant_admin', 'super_admin'].includes(r));
        return {
            user: this.buildAuthUser(user, roles, ctx),
            redirectTo: isAdmin ? '/admin' : '/',
            ...(await this.identities.signInRequirements(user.id, roles, 'password')),
        };
    }
    async refresh(req, res) {
        const ctx = this.requireTenant();
        const raw = this.cookie(req, auth_constants_1.REFRESH_COOKIE);
        if (!raw) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_REQUIRED',
                message: 'Authentication required.',
            });
        }
        const hash = this.tokens.hashToken(raw);
        const session = await this.sessions.findActiveByRefreshHash(hash);
        if (!session)
            return this.refreshWithReplacedToken(hash, raw, res);
        if (session.expiresAt < new Date()) {
            await this.sessions.revokeByJti(session.accessTokenJti, 'expired');
            throw new common_1.UnauthorizedException({
                code: 'AUTH_TOKEN_EXPIRED',
                message: 'Your session has expired.',
            });
        }
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: session.userId } }));
        const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
        if (!user || !identity || user.status === 'deactivated' || identity.status === 'disabled') {
            await this.sessions.revokeByJti(session.accessTokenJti, 'admin_revoked');
            throw new common_1.UnauthorizedException({
                code: 'AUTH_TOKEN_REVOKED',
                message: 'Your session is no longer valid.',
            });
        }
        if (user.status === 'locked' || this.identities.isLocked(identity)) {
            throw this.lockedError(user, identity);
        }
        const roles = await this.rolesOf(user.id);
        (0, workspace_status_1.assertWorkspaceOpen)(roles);
        const newJti = this.tokens.newJti();
        const newRefresh = this.tokens.newSessionRefreshToken(session.id);
        const newExpiresAt = this.sessionEndsAt(roles, session.persistent);
        await this.sessions.rotate(session, newJti, this.tokens.hashToken(newRefresh), newExpiresAt);
        const access = await this.tokens.signAccess({
            sub: user.id,
            tenant_id: ctx.tenantId,
            subdomain: ctx.subdomain,
            roles,
            jti: newJti,
        });
        (0, cookies_1.setAuthCookies)(res, access, newRefresh, { persistent: session.persistent, sessionExpiresAt: newExpiresAt });
        return { user: this.buildAuthUser(user, roles, ctx) };
    }
    async refreshWithReplacedToken(hash, raw, res) {
        const ctx = this.requireTenant();
        const revoked = () => new common_1.UnauthorizedException({ code: 'AUTH_TOKEN_REVOKED', message: 'Your session is no longer valid.' });
        const session = await this.sessions.findActiveByPreviousRefreshHash(hash);
        if (!session) {
            const sessionId = this.tokens.sessionIdOf(raw);
            const live = sessionId ? await this.sessions.findActiveById(sessionId) : null;
            if (live) {
                await this.sessions.revokeByJti(live.accessTokenJti, 'refresh_reuse');
                this.logger.warn(`Refresh token reuse: session ${live.id} ended (user ${live.userId}).`);
                await this.recordTokenReuse(live.userId, live.id);
            }
            throw revoked();
        }
        const fresh = !!session.rotatedAt && Date.now() - session.rotatedAt.getTime() <= auth_constants_1.REFRESH_GRACE_SEC * 1000;
        if (!fresh || session.expiresAt < new Date()) {
            await this.sessions.revokeByJti(session.accessTokenJti, fresh ? 'expired' : 'refresh_reuse');
            if (!fresh) {
                this.logger.warn(`Refresh token reuse: session ${session.id} ended (user ${session.userId}).`);
                await this.recordTokenReuse(session.userId, session.id);
            }
            throw revoked();
        }
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: session.userId } }));
        if (!user || user.status === 'deactivated')
            throw revoked();
        const roles = await this.rolesOf(user.id);
        const access = await this.tokens.signAccess({
            sub: user.id,
            tenant_id: ctx.tenantId,
            subdomain: ctx.subdomain,
            roles,
            jti: session.accessTokenJti,
        });
        (0, cookies_1.setAccessCookie)(res, access, session.persistent);
        return { user: this.buildAuthUser(user, roles, ctx) };
    }
    async logout(req, res) {
        try {
            const access = this.cookie(req, auth_constants_1.ACCESS_COOKIE);
            const refresh = this.cookie(req, auth_constants_1.REFRESH_COOKIE);
            const verified = access ? await this.tokens.verifyIgnoringExpiry(access) : null;
            if (verified?.jti) {
                const session = await this.sessions.findActiveByJti(verified.jti);
                await this.sessions.revokeByJti(verified.jti, 'user_logout');
                if (session)
                    await this.signInEvents.record({ event: 'sign_out', result: 'success', userId: session.userId, sessionId: session.id });
            }
            else if (refresh) {
                const session = await this.sessions.findActiveByRefreshHash(this.tokens.hashToken(refresh));
                if (session) {
                    await this.sessions.revokeByJti(session.accessTokenJti, 'user_logout');
                    await this.signInEvents.record({ event: 'sign_out', result: 'success', userId: session.userId, sessionId: session.id });
                }
            }
        }
        catch (err) {
            this.logger.warn(`logout cleanup failed: ${err.message}`);
        }
        (0, cookies_1.clearAuthCookies)(res);
    }
    async logoutAll(res) {
        const ctx = (0, async_context_1.getContext)();
        if (ctx.userId) {
            await this.sessions.revokeAllForUser(ctx.userId, 'user_logout');
            await this.signInEvents.record({ event: 'sign_out_all', result: 'success', userId: ctx.userId });
        }
        (0, cookies_1.clearAuthCookies)(res);
    }
    async exchange(exchangeToken, req, res) {
        const ctx = this.requireTenant();
        const raw = await this.redis.getDel(auth_constants_1.EXCHANGE_KEY_PREFIX + exchangeToken);
        const invalid = () => new common_1.UnauthorizedException({
            code: 'AUTH_EXCHANGE_TOKEN_INVALID',
            message: 'Your login session expired. Please log in again.',
        });
        if (!raw)
            throw invalid();
        const payload = JSON.parse(raw);
        const keepSignedIn = payload.keep ?? true;
        const method = payload.method ?? 'password';
        if (payload.tenantId !== ctx.tenantId)
            throw invalid();
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: payload.userId, deletedAt: (0, typeorm_1.IsNull)() } }));
        if (!user)
            throw invalid();
        const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
        if (!identity)
            throw invalid();
        const via = this.exchangeVia(payload.via, method);
        const row = { ...via, userId: user.id, email: user.email };
        await this.refusing(row, async () => {
            this.assertMembershipUsable(user);
            if (identity.status === 'disabled')
                throw this.disabledError();
            if (user.status === 'locked' || (method !== 'sso' && this.identities.isLocked(identity))) {
                throw this.lockedError(user, identity);
            }
            (0, workspace_status_1.assertWorkspaceOpen)(await this.rolesOf(user.id));
        });
        if (await this.needsSecondFactor(identity, req)) {
            const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId, method, keepSignedIn, false, via);
            return { twoFactorRequired: true, ...challenge };
        }
        return this.issueAuthFor(user, req, res, method, keepSignedIn, { signIn: via });
    }
    exchangeVia(via, method) {
        if (via === 'portal')
            return { method: 'portal', source: null };
        if (via === 'switch')
            return { method: 'switch', source: null };
        if (via === 'sso')
            return { method: 'sso', source: null };
        return { method, source: via === 'workspace' ? 'workspace' : 'central' };
    }
    async forgotPassword(email) {
        const ctx = (0, async_context_1.getContext)();
        const central = !ctx.tenantId || !ctx.subdomain;
        const generic = {
            message: 'If an account exists, a reset link has been sent.',
        };
        const normEmail = email.toLowerCase();
        const identity = await this.identities.findByEmail(normEmail);
        const here = identity && !central ? await this.findUserByEmail(normEmail) : null;
        const member = !identity
            ? false
            : central
                ? (await this.identities.memberships(identity.id)).some((m) => m.membershipStatus === 'active')
                : !!(here && here.status !== 'deactivated');
        void this.recordResetRequest(normEmail, central, identity?.id ?? null, here?.id ?? null);
        if (identity && member && identity.status !== 'disabled') {
            const { rawToken, expiresInMin } = await this.identities.createResetToken(identity.id);
            const link = central
                ? (0, tenant_url_2.tenantUrl)('app', `/reset-password?token=${rawToken}`)
                : (0, tenant_url_2.tenantUrl)(ctx.subdomain, `/admin/reset-password?token=${rawToken}`);
            await this.mail.send({
                to: identity.email,
                ...(0, mail_templates_2.passwordResetMail)(link, expiresInMin),
            });
        }
        return generic;
    }
    async resetPassword(token, newPassword) {
        const failed = this.passwords.validatePolicy(newPassword);
        if (failed.length > 0) {
            throw new common_1.BadRequestException({
                code: 'AUTH_PASSWORD_TOO_WEAK',
                message: 'Password does not meet the requirements.',
                details: { rules: failed },
            });
        }
        const identityId = await this.identities.consumeResetToken(token);
        if (!identityId) {
            await this.recordPasswordReset(null, { event: 'password_reset', result: 'failed', reason: 'expired_code', method: 'link' });
            throw new common_1.UnauthorizedException({
                code: 'AUTH_RESET_TOKEN_INVALID',
                message: 'This reset link is invalid or expired. Request a new one.',
            });
        }
        await this.identities.setPassword(identityId, await this.passwords.hash(newPassword), 'user_revoked');
        await this.recordPasswordReset(identityId, { event: 'password_reset', result: 'success', method: 'link' });
        return {
            message: 'Password updated. Please log in with your new password.',
        };
    }
    async issueAuthOrChallengeFor(user, req, res, authMethod, keepSignedIn = true, opts = {}) {
        const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
        if (identity && (await this.needsSecondFactor(identity, req))) {
            const ctx = this.requireTenant();
            const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId, authMethod, keepSignedIn, !!opts.joiningByInvite);
            return { twoFactorRequired: true, ...challenge };
        }
        return this.issueAuthFor(user, req, res, authMethod, keepSignedIn, opts);
    }
    async issueAuthFor(user, req, res, authMethod, keepSignedIn = true, opts = {}) {
        const ctx = this.requireTenant();
        const roles = await this.rolesOf(user.id);
        const ip = req.ip || '127.0.0.1';
        const ua = req.headers['user-agent'] || null;
        const via = opts.signIn ?? { method: authMethod, source: 'workspace' };
        await this.issueSessionAndCookies(user.id, roles, ctx, this.platformOf(req), ip, ua, res, authMethod, keepSignedIn, { ...via, userId: user.id, email: user.email, ip, userAgent: ua }, { joiningByInvite: opts.joiningByInvite });
        await this.noteDevice(user, roles, req, res);
        await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.update(user.id, { lastLoginAt: new Date() }));
        if (user.identityId)
            await this.identities.stampLogin(user.identityId);
        const isAdmin = roles.some((r) => ['tenant_admin', 'super_admin'].includes(r));
        return {
            user: this.buildAuthUser(user, roles, ctx),
            redirectTo: isAdmin ? '/admin' : '/',
            ...(await this.identities.signInRequirements(user.id, roles, authMethod)),
        };
    }
    async needsSecondFactor(identity, req) {
        const due = !!identity.totpResetAt && identity.totpResetAt <= new Date();
        const current = await this.identities.finalizeDueReset(identity);
        if (due) {
            await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity.id, { event: 'two_factor_reset_done', result: 'success', email: identity.email });
        }
        if (!current.totpEnabledAt)
            return false;
        const ctx = this.requireTenant();
        return !(await this.identities.isTrustedDevice(current.id, ctx.tenantId, this.cookie(req, auth_constants_1.TRUSTED_DEVICE_COOKIE)));
    }
    googleRequiredError() {
        return new common_1.ForbiddenException({
            code: 'AUTH_GOOGLE_REQUIRED',
            message: 'This workspace uses Google sign-in. Use "Continue with Google".',
        });
    }
    async rememberWorkspace(userId, tenantId) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: userId }, select: { id: true, identityId: true } }));
        if (user?.identityId)
            await this.identities.update(user.identityId, { lastTenantId: tenantId });
    }
    requireTenant() {
        const ctx = (0, async_context_1.getContext)();
        if (!ctx.tenantId || !ctx.subdomain) {
            throw new common_1.NotFoundException({
                code: 'TENANT_NOT_FOUND',
                message: 'No workspace found at this address.',
            });
        }
        return ctx;
    }
    cookie(req, name) {
        return req.cookies?.[name];
    }
    platformOf(req) {
        const raw = req.headers['x-client-platform'] || 'web';
        return (['web', 'android', 'ios'].includes(raw) ? raw : 'web');
    }
    findUserByEmail(email) {
        return this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { emailHash: (0, email_crypto_1.emailHash)(email), deletedAt: (0, typeorm_1.IsNull)() } }));
    }
    async rolesOf(userId) {
        const rows = await this.tenantDb.withRepo(user_role_entity_1.UserRole, (repo) => repo.find({ where: { userId } }));
        return rows.map((r) => r.role);
    }
    async issueSessionAndCookies(userId, roles, ctx, platform, ip, ua, res, authMethod, keepSignedIn, signIn, opts = {}) {
        await this.refusing(signIn, () => {
            (0, workspace_status_1.assertWorkspaceOpen)(roles);
            (0, sign_in_method_1.assertSignInMethodAllowed)(authMethod, opts);
            (0, sso_1.assertSsoRule)(roles, authMethod);
        });
        const jti = this.tokens.newJti();
        const sessionId = (0, crypto_1.randomUUID)();
        const refresh = this.tokens.newSessionRefreshToken(sessionId);
        const expiresAt = this.sessionEndsAt(roles, keepSignedIn);
        await this.sessions.createWithCap({
            id: sessionId,
            userId,
            accessTokenJti: jti,
            refreshTokenHash: this.tokens.hashToken(refresh),
            clientPlatform: platform,
            ipAddress: ip,
            userAgent: ua,
            expiresAt,
            authMethod,
            persistent: keepSignedIn,
        });
        await this.signInEvents.record({ ...signIn, event: 'sign_in', result: 'success', userId, sessionId });
        await this.rememberWorkspace(userId, ctx.tenantId);
        const access = await this.tokens.signAccess({
            sub: userId,
            tenant_id: ctx.tenantId,
            subdomain: ctx.subdomain,
            roles,
            jti,
        });
        (0, cookies_1.setAuthCookies)(res, access, refresh, { persistent: keepSignedIn, sessionExpiresAt: expiresAt });
    }
    async noteDevice(user, roles, req, res) {
        if (!user.identityId)
            return;
        try {
            const raw = this.cookie(req, auth_constants_1.DEVICE_COOKIE);
            if (raw && (await this.identities.touchDevice(user.identityId, this.tokens.hashToken(raw))))
                return;
            const seenBefore = await this.identities.hasDevices(user.identityId);
            const token = raw ?? this.tokens.newRefreshToken();
            const ua = req.headers['user-agent'] || null;
            await this.identities.addDevice(user.identityId, this.tokens.hashToken(token), ua);
            if (!raw) {
                const host = (req.hostname || '').toLowerCase();
                const parent = (process.env.COOKIE_DOMAIN || '').replace(/^\./, '').toLowerCase();
                res.cookie(auth_constants_1.DEVICE_COOKIE, token, {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === 'production',
                    sameSite: 'lax',
                    path: '/',
                    maxAge: auth_constants_1.DEVICE_COOKIE_DAYS * 86_400_000,
                    ...(parent && (host === parent || host.endsWith(`.${parent}`)) ? { domain: parent } : {}),
                });
            }
            const notify = roles.some((r) => auth_constants_1.SESSION_ADMIN_ROLES.includes(r)) || (0, auth_constants_1.newDeviceEmailForLearners)();
            if (!seenBefore || !notify)
                return;
            const sub = (0, async_context_1.getContext)().subdomain;
            const tz = await this.tenantDb.runInTenant((m) => (0, workspace_time_zone_1.workspaceTimeZone)(m));
            const now = new Date();
            const zoneName = new Intl.DateTimeFormat('en-IN', { timeZone: tz, timeZoneName: 'short' })
                .formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? tz;
            await this.mail.send({
                to: user.email,
                ...(0, mail_templates_1.newDeviceMail)({
                    workspace: (0, tenant_url_1.workspaceAddress)(sub),
                    device: (0, user_agent_1.describeUserAgent)(ua),
                    when: `${now.toLocaleString('en-IN', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' })} ${zoneName}`,
                    ip: req.ip || 'unknown',
                    resetLink: (0, tenant_url_2.tenantUrl)(sub, '/forgot-password'),
                }),
            });
        }
        catch (err) {
            this.logger.warn(`new-device check failed: ${err.message}`);
        }
    }
    sessionEndsAt(roles, persistent) {
        const s = (0, auth_constants_1.sessionSettings)();
        const hours = !persistent
            ? s.notKeptHours
            : 24 * (roles.some((r) => auth_constants_1.SESSION_ADMIN_ROLES.includes(r)) ? s.adminDays : s.learnerDays);
        return new Date(Date.now() + hours * 3_600_000);
    }
    buildAuthUser(user, roles, ctx) {
        return {
            id: user.id,
            email: user.email,
            name: user.name,
            avatarUrl: user.avatarUrl,
            roles,
            tenantId: ctx.tenantId,
            subdomain: ctx.subdomain,
        };
    }
    async recordFailed(email, userId, ip, ua, reason, attemptNo) {
        await this.signInEvents.record({
            event: 'sign_in',
            result: 'failed',
            reason,
            method: 'password',
            source: 'workspace',
            email,
            userId,
            ip,
            userAgent: ua,
            attemptNo: attemptNo ?? null,
        });
    }
    async refusing(row, check) {
        try {
            await check();
        }
        catch (err) {
            const reason = (0, sign_in_reason_1.signInFailReason)(err);
            if (reason)
                await this.signInEvents.record({ ...row, event: 'sign_in', result: 'failed', reason });
            throw err;
        }
    }
    async recordEarlyRefusal(email, ip, ua, reason) {
        try {
            const user = await this.findUserByEmail(email);
            await this.recordFailed(email, user?.id ?? null, ip, ua, reason);
        }
        catch (err) {
            this.logger.warn(`captcha sign-in event failed: ${err.message}`);
        }
    }
    async recordTokenReuse(userId, sessionId) {
        await this.signInEvents.record({ event: 'session_ended', result: 'success', reason: 'token_reuse', userId, sessionId });
    }
    async recordResetRequest(email, central, identityId, userId) {
        const entry = { event: 'password_reset_requested', result: 'success', method: 'link', email };
        if (!central)
            await this.signInEvents.record({ ...entry, source: 'workspace', userId });
        else
            await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identityId, { ...entry, source: 'central' });
    }
    async recordPasswordReset(identityId, entry) {
        const ctx = (0, async_context_1.getContext)();
        const central = !ctx.tenantId;
        const source = central ? 'central' : 'workspace';
        try {
            const identity = identityId ? await this.identities.findById(identityId) : null;
            const email = identity?.email ?? null;
            if (central || identityId) {
                await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identityId, { ...entry, source, email });
            }
            else {
                await this.signInEvents.record({ ...entry, source, email, userId: null });
            }
        }
        catch (err) {
            this.logger.warn(`password reset sign-in event failed: ${err.message}`);
        }
    }
    assertMembershipUsable(user) {
        if (user.status === 'deactivated') {
            throw new common_1.ForbiddenException({
                code: 'AUTH_ACCOUNT_DEACTIVATED',
                message: 'Your account has been deactivated.',
            });
        }
        if (user.status === 'pending_invite') {
            throw new common_1.ForbiddenException({
                code: 'AUTH_INVITE_PENDING',
                message: 'Please accept your invite first, using the link in your invite email.',
            });
        }
    }
    lockedError(user, identity) {
        const tempLocked = this.identities.isLocked(identity);
        return new common_1.ForbiddenException({
            code: 'AUTH_ACCOUNT_LOCKED',
            message: 'Your account is locked. Contact your administrator.',
            details: {
                lockedUntil: tempLocked ? identity.lockedUntil.toISOString() : null,
                lockReason: user.status === 'locked' ? 'admin_locked' : tempLocked ? 'failed_logins' : null,
            },
        });
    }
    disabledError() {
        return new common_1.ForbiddenException({
            code: 'AUTH_ACCOUNT_DISABLED',
            message: 'This account has been disabled. Contact support.',
        });
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = AuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        password_service_1.PasswordService,
        token_service_1.TokenService,
        session_service_1.SessionService,
        redis_service_1.RedisService,
        captcha_service_1.CaptchaService,
        two_factor_service_1.TwoFactorService,
        mail_service_1.MailService,
        identity_service_1.IdentityService,
        sign_in_event_service_1.SignInEventService])
], AuthService);
//# sourceMappingURL=auth.service.js.map