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
var GoogleAuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleAuthService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const crypto_1 = require("crypto");
const async_context_1 = require("../../../common/context/async-context");
const redis_service_1 = require("../../../common/services/redis.service");
const tenant_url_1 = require("../../../common/tenant-url");
const single_workspace_1 = require("../../../common/single-workspace");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const identity_service_1 = require("../../../database/identity/identity.service");
const central_auth_service_1 = require("./central-auth.service");
const auth_constants_1 = require("../auth.constants");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const sign_in_reason_1 = require("../sign-in-reason");
const GOOGLE_FAIL_REASONS = {
    AUTH_GOOGLE_EMAIL_NOT_FOUND: 'no_user',
    AUTH_ACCOUNT_LOCKED: 'locked',
    AUTH_GOOGLE_EMAIL_MISMATCH: 'google_email_mismatch',
    AUTH_PASSWORD_REQUIRED: 'wrong_auth_method',
    TENANT_PAUSED: 'workspace_blocked',
    TENANT_SUSPENDED: 'workspace_blocked',
};
class GoogleAuthError extends Error {
    googleCode;
    constructor(googleCode) {
        super(googleCode);
        this.googleCode = googleCode;
    }
}
const OAUTH_START_KEY_PREFIX = 'auth:oauth:';
let GoogleAuthService = GoogleAuthService_1 = class GoogleAuthService {
    identities;
    redis;
    central;
    tenantRepo;
    signInEvents;
    logger = new common_1.Logger(GoogleAuthService_1.name);
    constructor(identities, redis, central, tenantRepo, signInEvents) {
        this.identities = identities;
        this.redis = redis;
        this.central = central;
        this.tenantRepo = tenantRepo;
        this.signInEvents = signInEvents;
    }
    async initiate(req, res) {
        const ctx = (0, async_context_1.getContext)();
        const keep = req.query['keep'] === '0' ? '0' : '1';
        const to = req.query['to'] === 'admin' ? 'admin' : null;
        const single = (0, single_workspace_1.singleWorkspace)();
        if (ctx.tenantId && !single) {
            const q = new URLSearchParams({ from: ctx.subdomain, keep, ...(to ? { to } : {}) });
            res.redirect(`${(0, tenant_url_1.centralAppUrl)()}/api/v1/auth/google/initiate?${q.toString()}`);
            return;
        }
        const rawFrom = single ?? (typeof req.query['from'] === 'string' ? req.query['from'].toLowerCase() : '');
        const from = /^[a-z0-9-]{1,63}$/.test(rawFrom) ? rawFrom : null;
        if (from) {
            const tenant = await this.tenantRepo.findOne({ where: { subdomain: from } });
            if (!tenant || tenant.deletedAt || tenant.status === 'deleted') {
                res.redirect(this.startPage(null, null, 'AUTH_GOOGLE_FAILED'));
                return;
            }
            if (tenant.status === 'suspended') {
                res.redirect(this.startPage(from, to, 'TENANT_SUSPENDED'));
                return;
            }
            if (tenant.authMode === 'password_only') {
                res.redirect(this.startPage(from, to, 'AUTH_PASSWORD_REQUIRED'));
                return;
            }
        }
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) {
            this.logger.warn('GOOGLE_CLIENT_ID not configured — cannot start OAuth');
            res.redirect(this.startPage(from, to, 'AUTH_GOOGLE_FAILED'));
            return;
        }
        const state = (0, crypto_1.randomBytes)(24).toString('base64url');
        res.cookie(auth_constants_1.OAUTH_STATE_COOKIE, state, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/',
            maxAge: auth_constants_1.OAUTH_STATE_TTL_SEC * 1000,
        });
        const start = { from, to, keep: keep === '1' };
        await this.redis.setEx(OAUTH_START_KEY_PREFIX + state, JSON.stringify(start), auth_constants_1.OAUTH_STATE_TTL_SEC);
        const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: this.redirectUri(),
            response_type: 'code',
            scope: 'openid email profile',
            state,
            prompt: 'select_account',
        });
        res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
    }
    async callback(code, stateParam, req, res) {
        const stateCookie = req.cookies?.[auth_constants_1.OAUTH_STATE_COOKIE];
        res.clearCookie(auth_constants_1.OAUTH_STATE_COOKIE, { path: '/' });
        const raw = stateParam ? await this.redis.getDel(OAUTH_START_KEY_PREFIX + stateParam) : null;
        const start = raw ? JSON.parse(raw) : { from: null, to: null, keep: true };
        if (!code || !stateCookie || stateCookie !== stateParam || !raw) {
            res.redirect(this.startPage(start.from, start.to, 'AUTH_GOOGLE_STATE_INVALID'));
            return;
        }
        let email = null;
        try {
            const profile = await this.exchangeCode(code, this.redirectUri());
            email = profile.email;
            const identity = await this.signInIdentity(profile.email, profile.sub);
            const where = await this.central.enterAfterGoogle(identity, start.from, start.keep);
            if ('pickerToken' in where) {
                res.redirect(`${(0, tenant_url_1.centralAppUrl)()}/login?picker=${encodeURIComponent(where.pickerToken)}`);
                return;
            }
            res.redirect((0, tenant_url_1.workspaceUrlFromCentral)(where.subdomain, `/auth/callback?exchange=${encodeURIComponent(where.exchangeToken)}`));
        }
        catch (err) {
            const signInCode = err.signInCode;
            const codeStr = signInCode ?? (err instanceof GoogleAuthError ? err.googleCode : 'AUTH_GOOGLE_FAILED');
            if (!signInCode && !(err instanceof GoogleAuthError)) {
                this.logger.error(`Google callback failed: ${err.message}`);
            }
            const reason = GOOGLE_FAIL_REASONS[codeStr];
            if (email && reason)
                await this.recordFailed(email, start.from, reason);
            res.redirect(this.startPage(start.from, start.to, codeStr));
        }
    }
    async recordFailed(email, from, reason) {
        try {
            const identity = await this.identities.findByEmail(email);
            const entry = { event: 'sign_in', result: 'failed', reason, method: 'google', email };
            if (!from) {
                await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity?.id ?? null, { ...entry, source: 'central' });
                return;
            }
            const tenant = await this.tenantRepo.findOne({ where: { subdomain: from } });
            if (!tenant)
                return;
            const member = identity ? (await this.identities.memberships(identity.id)).find((m) => m.tenantId === tenant.id) : undefined;
            await this.signInEvents.record({ ...entry, source: 'workspace', userId: member?.tenantUserId ?? null }, tenant.schemaName);
        }
        catch (err) {
            this.logger.warn(`Google sign-in event failed: ${err.message}`);
        }
    }
    async signInIdentity(email, sub) {
        const identity = await this.identities.findByEmail(email);
        if (!identity)
            throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_NOT_FOUND');
        if (identity.status === 'disabled' || this.identities.isLocked(identity)) {
            throw new GoogleAuthError('AUTH_ACCOUNT_LOCKED');
        }
        const linkedTo = await this.identities.findLogin('google', sub);
        if (linkedTo && linkedTo.identityId !== identity.id) {
            throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_MISMATCH');
        }
        const own = await this.identities.loginsFor(identity.id, 'google');
        if (own.some((l) => l.subject !== sub)) {
            throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_MISMATCH');
        }
        if (linkedTo)
            await this.identities.touchLogin(linkedTo.id);
        else
            await this.identities.linkLogin(identity.id, 'google', sub);
        return identity;
    }
    async exchangeCode(code, redirectUri) {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
        if (!clientId || !clientSecret) {
            this.logger.error('Google OAuth env not configured (id/secret missing)');
            throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
        }
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code,
                client_id: clientId,
                client_secret: clientSecret,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code',
            }),
        });
        const tokenJson = (await tokenRes.json().catch(() => ({})));
        if (!tokenRes.ok || !tokenJson.access_token) {
            this.logger.error(`Google token exchange failed (HTTP ${tokenRes.status}): ` +
                `${tokenJson.error ?? 'unknown'} — ${tokenJson.error_description ?? ''} ` +
                `[redirect_uri=${redirectUri}]`);
            throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
        }
        const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        if (!infoRes.ok) {
            this.logger.error(`Google userinfo failed (HTTP ${infoRes.status})`);
            throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
        }
        const info = (await infoRes.json());
        if (!info.email || !info.sub)
            throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
        if (info.email_verified !== true)
            throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_UNVERIFIED');
        return { email: info.email, sub: info.sub };
    }
    redirectUri() {
        return `${(0, tenant_url_1.centralAppUrl)()}/api/v1/auth/google/callback`;
    }
    startPage(from, to, code) {
        const q = `?error=${encodeURIComponent(code)}`;
        if (!from)
            return `${(0, tenant_url_1.centralAppUrl)()}/login${q}`;
        return (0, tenant_url_1.workspaceUrlFromCentral)(from, `${to === 'admin' ? '/admin' : ''}/login${q}`);
    }
};
exports.GoogleAuthService = GoogleAuthService;
exports.GoogleAuthService = GoogleAuthService = GoogleAuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(3, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [identity_service_1.IdentityService,
        redis_service_1.RedisService,
        central_auth_service_1.CentralAuthService,
        typeorm_2.Repository,
        sign_in_event_service_1.SignInEventService])
], GoogleAuthService);
//# sourceMappingURL=google-auth.service.js.map