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
exports.TwoFactorController = void 0;
const rate_limit_1 = require("../../../common/rate-limit/rate-limit");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const public_decorator_1 = require("../../../common/decorators/public.decorator");
const allow_without_two_factor_decorator_1 = require("../../../common/decorators/allow-without-two-factor.decorator");
const identity_service_1 = require("../../../database/identity/identity.service");
const async_context_1 = require("../../../common/context/async-context");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const jwt_auth_guard_1 = require("../jwt-auth.guard");
const auth_constants_1 = require("../auth.constants");
const auth_service_1 = require("../services/auth.service");
const two_factor_service_1 = require("../services/two-factor.service");
const two_factor_dto_1 = require("../dto/two-factor.dto");
let TwoFactorController = class TwoFactorController {
    twoFactor;
    auth;
    identities;
    constructor(twoFactor, auth, identities) {
        this.twoFactor = twoFactor;
        this.auth = auth;
        this.identities = identities;
    }
    async verify(dto, req, res) {
        const { user, method, keepSignedIn, joiningByInvite, signIn } = await this.twoFactor.verifyChallenge(dto.challengeToken, dto.code);
        if (dto.trustDevice && user.identityId) {
            const { rawToken, maxAgeMs } = await this.identities.createTrustedDevice(user.identityId, (0, async_context_1.getContext)().tenantId, req.headers['user-agent'] || null, (0, auth_constants_1.twoFactorSettings)().trustDays);
            res.cookie(auth_constants_1.TRUSTED_DEVICE_COOKIE, rawToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                path: '/',
                maxAge: maxAgeMs,
            });
        }
        return this.auth.issueAuthFor(user, req, res, method, keepSignedIn, { joiningByInvite, signIn });
    }
    requestReset(dto, req) {
        return this.twoFactor.requestReset(dto.email, dto.password, req.ip || '127.0.0.1', dto.captchaToken);
    }
    confirmReset(dto) {
        return this.twoFactor.confirmReset(dto.email, dto.code);
    }
    cancelReset(dto) {
        return this.twoFactor.cancelReset(dto.token);
    }
    status(user) {
        return this.twoFactor.status(user.sub);
    }
    setup(dto, user) {
        return this.twoFactor.setup(user.sub, dto.password, user.jti);
    }
    enable(dto, user) {
        return this.twoFactor.enable(user.sub, dto.code);
    }
    async disable(dto, user) {
        await this.twoFactor.disable(user.sub, dto.password);
    }
    regenerate(dto, user) {
        return this.twoFactor.regenerateRecoveryCodes(user.sub, dto.password);
    }
};
exports.TwoFactorController = TwoFactorController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('verify'),
    (0, rate_limit_1.RateLimit)('signin'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Complete a 2FA login challenge (sets auth cookies)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.VerifyTwoFactorDto, Object, Object]),
    __metadata("design:returntype", Promise)
], TwoFactorController.prototype, "verify", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('reset/request'),
    (0, rate_limit_1.RateLimit)('reset'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Lost phone and codes: prove the password, get a code by email' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.RequestTwoFactorResetDto, Object]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "requestReset", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('reset/confirm'),
    (0, rate_limit_1.RateLimit)('reset'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Confirm with the emailed code: 2FA is removed after the waiting period' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.ConfirmTwoFactorResetDto]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "confirmReset", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('reset/cancel'),
    (0, rate_limit_1.RateLimit)('reset'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Cancel a scheduled 2FA reset (link from the email)' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.CancelTwoFactorResetDto]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "cancelReset", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Get)('status'),
    (0, swagger_1.ApiOperation)({ summary: 'Whether 2FA is on for the current user' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "status", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Post)('setup'),
    (0, rate_limit_1.RateLimit)('password'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Start 2FA enrolment — returns the QR code and seed' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.SetupTwoFactorDto, Object]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "setup", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Post)('enable'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Confirm enrolment with a code — returns recovery codes (shown once)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.EnableTwoFactorDto, Object]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "enable", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Post)('disable'),
    (0, rate_limit_1.RateLimit)('password'),
    (0, common_1.HttpCode)(204),
    (0, swagger_1.ApiOperation)({ summary: 'Turn 2FA off (requires the current password)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.DisableTwoFactorDto, Object]),
    __metadata("design:returntype", Promise)
], TwoFactorController.prototype, "disable", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Post)('recovery-codes'),
    (0, rate_limit_1.RateLimit)('password'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Replace the unused recovery codes (requires the current password)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [two_factor_dto_1.DisableTwoFactorDto, Object]),
    __metadata("design:returntype", void 0)
], TwoFactorController.prototype, "regenerate", null);
exports.TwoFactorController = TwoFactorController = __decorate([
    (0, swagger_1.ApiTags)('auth'),
    (0, common_1.Controller)('auth/2fa'),
    (0, allow_without_two_factor_decorator_1.AllowWithoutTwoFactor)(),
    __metadata("design:paramtypes", [two_factor_service_1.TwoFactorService,
        auth_service_1.AuthService,
        identity_service_1.IdentityService])
], TwoFactorController);
//# sourceMappingURL=two-factor.controller.js.map