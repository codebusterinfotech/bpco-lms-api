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
exports.ProfileController = void 0;
const rate_limit_1 = require("../../../common/rate-limit/rate-limit");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const profile_service_1 = require("../services/profile.service");
const profile_dto_1 = require("../dto/profile.dto");
const password_reset_service_1 = require("../../auth/services/password-reset.service");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const allow_without_password_change_decorator_1 = require("../../../common/decorators/allow-without-password-change.decorator");
let ProfileController = class ProfileController {
    svc;
    passwordReset;
    signInEvents;
    constructor(svc, passwordReset, signInEvents) {
        this.svc = svc;
        this.passwordReset = passwordReset;
        this.signInEvents = signInEvents;
    }
    updateMe(dto) {
        return this.svc.updateMe(dto);
    }
    async changePassword(dto, user) {
        await this.svc.changePassword(dto, user.jti);
    }
    async requestPasswordChange(dto, user) {
        const sent = dto.method === 'otp'
            ? await this.passwordReset.sendResetOtp(user.sub)
            : await this.passwordReset.sendResetLink(user.sub);
        await this.signInEvents.record({
            event: 'password_change_code_sent',
            result: 'success',
            method: dto.method === 'otp' ? 'code' : 'link',
            userId: user.sub,
        });
        return sent;
    }
    async confirmPasswordOtp(dto, user) {
        await this.passwordReset.confirmOtp(user.sub, dto.otp, dto.newPassword);
    }
};
exports.ProfileController = ProfileController;
__decorate([
    (0, common_1.Patch)(),
    (0, swagger_1.ApiOperation)({ summary: 'Update own editable profile fields' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [profile_dto_1.UpdateMeDto]),
    __metadata("design:returntype", void 0)
], ProfileController.prototype, "updateMe", null);
__decorate([
    (0, common_1.Post)('change-password'),
    (0, rate_limit_1.RateLimit)('password'),
    (0, allow_without_password_change_decorator_1.AllowWithoutPasswordChange)(),
    (0, common_1.HttpCode)(204),
    (0, swagger_1.ApiOperation)({ summary: 'Change own password (revokes other sessions)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [profile_dto_1.ChangePasswordDto, Object]),
    __metadata("design:returntype", Promise)
], ProfileController.prototype, "changePassword", null);
__decorate([
    (0, common_1.Post)('password-change/request'),
    (0, rate_limit_1.RateLimit)('reset'),
    (0, allow_without_password_change_decorator_1.AllowWithoutPasswordChange)(),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Email yourself a password-reset link or OTP' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [profile_dto_1.RequestPasswordChangeDto, Object]),
    __metadata("design:returntype", Promise)
], ProfileController.prototype, "requestPasswordChange", null);
__decorate([
    (0, common_1.Post)('password-change/confirm-otp'),
    (0, rate_limit_1.RateLimit)('reset'),
    (0, allow_without_password_change_decorator_1.AllowWithoutPasswordChange)(),
    (0, common_1.HttpCode)(204),
    (0, swagger_1.ApiOperation)({ summary: 'Set a new password with the emailed OTP (revokes all sessions)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [profile_dto_1.ConfirmPasswordOtpDto, Object]),
    __metadata("design:returntype", Promise)
], ProfileController.prototype, "confirmPasswordOtp", null);
exports.ProfileController = ProfileController = __decorate([
    (0, swagger_1.ApiTags)('me'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('me'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:paramtypes", [profile_service_1.ProfileService,
        password_reset_service_1.PasswordResetService,
        sign_in_event_service_1.SignInEventService])
], ProfileController);
//# sourceMappingURL=profile.controller.js.map