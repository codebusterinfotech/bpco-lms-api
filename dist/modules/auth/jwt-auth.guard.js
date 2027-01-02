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
exports.JwtAuthGuard = void 0;
const workspace_status_1 = require("../../common/workspace-status");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const async_context_1 = require("../../common/context/async-context");
const public_decorator_1 = require("../../common/decorators/public.decorator");
const allow_without_two_factor_decorator_1 = require("../../common/decorators/allow-without-two-factor.decorator");
const allow_without_password_change_decorator_1 = require("../../common/decorators/allow-without-password-change.decorator");
const identity_service_1 = require("../../database/identity/identity.service");
const auth_constants_1 = require("./auth.constants");
const token_service_1 = require("./services/token.service");
const session_service_1 = require("./services/session.service");
let JwtAuthGuard = class JwtAuthGuard {
    tokens;
    sessions;
    reflector;
    identities;
    constructor(tokens, sessions, reflector, identities) {
        this.tokens = tokens;
        this.sessions = sessions;
        this.reflector = reflector;
        this.identities = identities;
    }
    async canActivate(context) {
        const isPublic = this.reflector.getAllAndOverride(public_decorator_1.IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (isPublic)
            return true;
        const req = context.switchToHttp().getRequest();
        const token = this.extractToken(req);
        if (!token) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_REQUIRED',
                message: 'Authentication required.',
            });
        }
        let payload;
        try {
            payload = await this.tokens.verifyAccess(token);
        }
        catch (err) {
            const expired = err?.name === 'TokenExpiredError';
            throw new common_1.UnauthorizedException({
                code: expired ? 'AUTH_TOKEN_EXPIRED' : 'AUTH_REQUIRED',
                message: expired
                    ? 'Your session has expired.'
                    : 'Authentication required.',
            });
        }
        const ctx = (0, async_context_1.getContext)();
        if (!ctx.tenantId || payload.tenant_id !== ctx.tenantId) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_REQUIRED',
                message: 'Authentication required.',
            });
        }
        const found = await this.sessions.findActiveWithRoles(payload.jti);
        const session = found?.session;
        if (!session || session.expiresAt < new Date()) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_TOKEN_REVOKED',
                message: 'Your session is no longer valid.',
            });
        }
        payload = { ...payload, roles: found.roles };
        ctx.userId = payload.sub;
        ctx.roles = payload.roles ?? [];
        ctx.authMethod = session.authMethod ?? 'password';
        req.user = payload;
        const targets = [context.getHandler(), context.getClass()];
        const block = (0, workspace_status_1.workspaceBlock)(ctx.tenantStatus, payload.roles ?? []);
        if (block)
            throw new common_1.ForbiddenException(block);
        if (ctx.tenantStatus === 'paused' && !this.reflector.getAllAndOverride(workspace_status_1.ALLOW_WHEN_PAUSED_KEY, targets)) {
            throw new common_1.ForbiddenException({
                code: 'TENANT_PAUSED_ADMIN',
                message: 'Your workspace is paused. Choose a plan to continue.',
            });
        }
        const needs = await this.identities.signInRequirements(payload.sub, payload.roles ?? [], ctx.authMethod);
        if (needs.passwordChangeRequired &&
            !this.reflector.getAllAndOverride(allow_without_password_change_decorator_1.ALLOW_WITHOUT_PASSWORD_CHANGE_KEY, targets)) {
            throw new common_1.ForbiddenException({
                code: 'AUTH_PASSWORD_CHANGE_REQUIRED',
                message: 'Your admin set a temporary password. Choose your own password to continue.',
            });
        }
        const allowWithout = this.reflector.getAllAndOverride(allow_without_two_factor_decorator_1.ALLOW_WITHOUT_TWO_FACTOR_KEY, targets);
        if (!allowWithout && needs.twoFactorSetupRequired) {
            throw new common_1.ForbiddenException({
                code: 'AUTH_2FA_SETUP_REQUIRED',
                message: 'Your workspace requires two-factor authentication. Set it up to continue.',
            });
        }
        return true;
    }
    extractToken(req) {
        const cookieToken = req.cookies?.[auth_constants_1.ACCESS_COOKIE];
        if (cookieToken)
            return cookieToken;
        const auth = req.headers.authorization;
        if (auth?.startsWith('Bearer '))
            return auth.slice(7);
        return null;
    }
};
exports.JwtAuthGuard = JwtAuthGuard;
exports.JwtAuthGuard = JwtAuthGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [token_service_1.TokenService,
        session_service_1.SessionService,
        core_1.Reflector,
        identity_service_1.IdentityService])
], JwtAuthGuard);
//# sourceMappingURL=jwt-auth.guard.js.map