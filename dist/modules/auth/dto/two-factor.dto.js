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
exports.DisableTwoFactorDto = exports.SetupTwoFactorDto = exports.CancelTwoFactorResetDto = exports.ConfirmTwoFactorResetDto = exports.RequestTwoFactorResetDto = exports.VerifyTwoFactorDto = exports.EnableTwoFactorDto = void 0;
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
class EnableTwoFactorDto {
    code;
}
exports.EnableTwoFactorDto = EnableTwoFactorDto;
__decorate([
    (0, swagger_1.ApiProperty)({ example: '123456', description: 'Current 6-digit code from the authenticator app' }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from your authenticator app.' }),
    __metadata("design:type", String)
], EnableTwoFactorDto.prototype, "code", void 0);
class VerifyTwoFactorDto {
    challengeToken;
    code;
    trustDevice;
}
exports.VerifyTwoFactorDto = VerifyTwoFactorDto;
__decorate([
    (0, swagger_1.ApiProperty)({ description: 'Challenge token returned by /auth/login' }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], VerifyTwoFactorDto.prototype, "challengeToken", void 0);
__decorate([
    (0, swagger_1.ApiProperty)({
        example: '123456',
        description: 'A 6-digit authenticator code, or one of the recovery codes',
    }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(6),
    (0, class_validator_1.MaxLength)(20),
    __metadata("design:type", String)
], VerifyTwoFactorDto.prototype, "code", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Trust this browser for this workspace (skips the code for 30 days)' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], VerifyTwoFactorDto.prototype, "trustDevice", void 0);
class RequestTwoFactorResetDto {
    email;
    password;
    captchaToken;
}
exports.RequestTwoFactorResetDto = RequestTwoFactorResetDto;
__decorate([
    (0, swagger_1.ApiProperty)(),
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], RequestTwoFactorResetDto.prototype, "email", void 0);
__decorate([
    (0, swagger_1.ApiProperty)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(72),
    __metadata("design:type", String)
], RequestTwoFactorResetDto.prototype, "password", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({
        description: 'reCAPTCHA v3 token. Only needed once the API answers AUTH_CAPTCHA_REQUIRED, after repeated failures (SEC50).',
    }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(4000),
    __metadata("design:type", String)
], RequestTwoFactorResetDto.prototype, "captchaToken", void 0);
class ConfirmTwoFactorResetDto {
    email;
    code;
}
exports.ConfirmTwoFactorResetDto = ConfirmTwoFactorResetDto;
__decorate([
    (0, swagger_1.ApiProperty)(),
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], ConfirmTwoFactorResetDto.prototype, "email", void 0);
__decorate([
    (0, swagger_1.ApiProperty)({ example: '123456' }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from the email.' }),
    __metadata("design:type", String)
], ConfirmTwoFactorResetDto.prototype, "code", void 0);
class CancelTwoFactorResetDto {
    token;
}
exports.CancelTwoFactorResetDto = CancelTwoFactorResetDto;
__decorate([
    (0, swagger_1.ApiProperty)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(10),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], CancelTwoFactorResetDto.prototype, "token", void 0);
class SetupTwoFactorDto {
    password;
}
exports.SetupTwoFactorDto = SetupTwoFactorDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Current account password (not needed for a Google-only account)' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(72),
    __metadata("design:type", String)
], SetupTwoFactorDto.prototype, "password", void 0);
class DisableTwoFactorDto {
    password;
}
exports.DisableTwoFactorDto = DisableTwoFactorDto;
__decorate([
    (0, swagger_1.ApiProperty)({ description: 'Current account password' }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(72),
    __metadata("design:type", String)
], DisableTwoFactorDto.prototype, "password", void 0);
//# sourceMappingURL=two-factor.dto.js.map