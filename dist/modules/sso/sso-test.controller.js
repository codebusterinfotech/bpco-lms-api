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
exports.SsoTestController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const sso_test_service_1 = require("./sso-test.service");
const sso_test_guard_1 = require("./sso-test.guard");
class SsoTestCodeDto {
    code;
}
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], SsoTestCodeDto.prototype, "code", void 0);
class SsoTestPeopleDto extends SsoTestCodeDto {
    q;
    page;
}
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], SsoTestPeopleDto.prototype, "q", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(100000),
    __metadata("design:type", Number)
], SsoTestPeopleDto.prototype, "page", void 0);
class SsoTestTokenDto extends SsoTestCodeDto {
    number;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], SsoTestTokenDto.prototype, "number", void 0);
let SsoTestController = class SsoTestController {
    test;
    constructor(test) {
        this.test = test;
    }
    people(dto) {
        return this.test.people(dto.q, dto.page);
    }
    token(dto) {
        return this.test.token(dto.number);
    }
};
exports.SsoTestController = SsoTestController;
__decorate([
    (0, common_1.Post)('people'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [SsoTestPeopleDto]),
    __metadata("design:returntype", Promise)
], SsoTestController.prototype, "people", null);
__decorate([
    (0, common_1.Post)('token'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [SsoTestTokenDto]),
    __metadata("design:returntype", Promise)
], SsoTestController.prototype, "token", null);
exports.SsoTestController = SsoTestController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.UseGuards)(sso_test_guard_1.SsoTestPageGuard),
    (0, common_1.Controller)('sso/test'),
    __metadata("design:paramtypes", [sso_test_service_1.SsoTestService])
], SsoTestController);
//# sourceMappingURL=sso-test.controller.js.map