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
exports.CentralAuthController = void 0;
const rate_limit_1 = require("../../../common/rate-limit/rate-limit");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const public_decorator_1 = require("../../../common/decorators/public.decorator");
const single_workspace_1 = require("../../../common/single-workspace");
const central_auth_service_1 = require("../services/central-auth.service");
const central_login_dto_1 = require("../dto/central-login.dto");
const workspace_picker_dto_1 = require("../dto/workspace-picker.dto");
let CentralAuthController = class CentralAuthController {
    central;
    constructor(central) {
        this.central = central;
    }
    centralLogin(dto, req) {
        return this.central.centralLogin(dto.email, dto.password, req.ip || '127.0.0.1', dto.captchaToken, dto.keepSignedIn ?? true);
    }
    workspacePicker(dto) {
        return this.central.workspacePicker(dto.pickerToken, dto.tenantId);
    }
    pickerOptions(dto) {
        return this.central.pickerOptions(dto.pickerToken);
    }
};
exports.CentralAuthController = CentralAuthController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('central-login'),
    (0, rate_limit_1.RateLimit)('signin'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({
        summary: 'Central login — resolve workspace(s) by email across tenants',
    }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [central_login_dto_1.CentralLoginDto, Object]),
    __metadata("design:returntype", void 0)
], CentralAuthController.prototype, "centralLogin", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('workspace-picker'),
    (0, rate_limit_1.RateLimit)('signin'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Select a workspace; returns an exchange token' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [workspace_picker_dto_1.WorkspacePickerDto]),
    __metadata("design:returntype", void 0)
], CentralAuthController.prototype, "workspacePicker", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('picker-options'),
    (0, rate_limit_1.RateLimit)('signin'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Workspaces behind a picker token (after Google sign-in on app.)' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [workspace_picker_dto_1.PickerOptionsDto]),
    __metadata("design:returntype", void 0)
], CentralAuthController.prototype, "pickerOptions", null);
exports.CentralAuthController = CentralAuthController = __decorate([
    (0, swagger_1.ApiTags)('auth'),
    (0, common_1.Controller)('auth'),
    (0, common_1.UseGuards)(single_workspace_1.MultiWorkspaceOnlyGuard),
    __metadata("design:paramtypes", [central_auth_service_1.CentralAuthService])
], CentralAuthController);
//# sourceMappingURL=central-auth.controller.js.map