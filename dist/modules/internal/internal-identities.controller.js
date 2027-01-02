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
exports.InternalIdentitiesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const two_factor_service_1 = require("../auth/services/two-factor.service");
const internal_auth_1 = require("./internal-auth");
class ApproveResetDto {
    email;
    reason;
}
__decorate([
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], ApproveResetDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(5),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ApproveResetDto.prototype, "reason", void 0);
let InternalIdentitiesController = class InternalIdentitiesController {
    twoFactor;
    constructor(twoFactor) {
        this.twoFactor = twoFactor;
    }
    async approve(dto) {
        await this.twoFactor.approvePendingReset(dto.email);
        return { approved: true };
    }
};
exports.InternalIdentitiesController = InternalIdentitiesController;
__decorate([
    (0, common_1.Post)('2fa-reset/approve'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ApproveResetDto]),
    __metadata("design:returntype", Promise)
], InternalIdentitiesController.prototype, "approve", null);
exports.InternalIdentitiesController = InternalIdentitiesController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.Controller)('internal/identities'),
    (0, common_1.UseGuards)(internal_auth_1.InternalAuthGuard),
    (0, common_1.UseInterceptors)(internal_auth_1.InternalAuditInterceptor),
    __metadata("design:paramtypes", [two_factor_service_1.TwoFactorService])
], InternalIdentitiesController);
//# sourceMappingURL=internal-identities.controller.js.map