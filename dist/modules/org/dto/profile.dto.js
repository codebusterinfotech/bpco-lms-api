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
exports.ConfirmPasswordOtpDto = exports.RequestPasswordChangeDto = exports.ChangePasswordDto = exports.UpdateMeDto = exports.AcceptInviteDto = void 0;
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
class AcceptInviteDto {
    name;
    password;
}
exports.AcceptInviteDto = AcceptInviteDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ maxLength: 255 }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], AcceptInviteDto.prototype, "name", void 0);
__decorate([
    (0, swagger_1.ApiProperty)({ minLength: 8, maxLength: 72 }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(8),
    (0, class_validator_1.MaxLength)(72),
    (0, class_validator_1.Matches)(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
        message: 'Password must include at least one letter and one number',
    }),
    __metadata("design:type", String)
], AcceptInviteDto.prototype, "password", void 0);
class UpdateMeDto {
    name;
    designation;
    employeeId;
    mobile;
}
exports.UpdateMeDto = UpdateMeDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ maxLength: 255 }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], UpdateMeDto.prototype, "name", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ maxLength: 255, nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", Object)
], UpdateMeDto.prototype, "designation", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ maxLength: 100, nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], UpdateMeDto.prototype, "employeeId", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ maxLength: 20, nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(20),
    __metadata("design:type", Object)
], UpdateMeDto.prototype, "mobile", void 0);
class ChangePasswordDto {
    currentPassword;
    newPassword;
}
exports.ChangePasswordDto = ChangePasswordDto;
__decorate([
    (0, swagger_1.ApiProperty)({ maxLength: 72 }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(72),
    __metadata("design:type", String)
], ChangePasswordDto.prototype, "currentPassword", void 0);
__decorate([
    (0, swagger_1.ApiProperty)({ minLength: 8, maxLength: 72 }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(8),
    (0, class_validator_1.MaxLength)(72),
    (0, class_validator_1.Matches)(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
        message: 'Password must include at least one letter and one number',
    }),
    __metadata("design:type", String)
], ChangePasswordDto.prototype, "newPassword", void 0);
class RequestPasswordChangeDto {
    method;
}
exports.RequestPasswordChangeDto = RequestPasswordChangeDto;
__decorate([
    (0, swagger_1.ApiProperty)({ enum: ['link', 'otp'], default: 'link' }),
    (0, class_validator_1.IsIn)(['link', 'otp']),
    __metadata("design:type", String)
], RequestPasswordChangeDto.prototype, "method", void 0);
class ConfirmPasswordOtpDto {
    otp;
    newPassword;
}
exports.ConfirmPasswordOtpDto = ConfirmPasswordOtpDto;
__decorate([
    (0, swagger_1.ApiProperty)({ example: '123456', description: '6-digit code from the email' }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from the email.' }),
    __metadata("design:type", String)
], ConfirmPasswordOtpDto.prototype, "otp", void 0);
__decorate([
    (0, swagger_1.ApiProperty)({ example: 'NewPass123', description: 'min 8 chars, ≥1 letter, ≥1 number', maxLength: 72 }),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(72),
    __metadata("design:type", String)
], ConfirmPasswordOtpDto.prototype, "newPassword", void 0);
//# sourceMappingURL=profile.dto.js.map