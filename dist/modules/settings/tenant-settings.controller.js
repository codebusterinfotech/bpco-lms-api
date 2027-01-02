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
exports.TenantSettingsController = void 0;
const common_1 = require("@nestjs/common");
const limited_upload_interceptor_1 = require("../../common/interceptors/limited-upload.interceptor");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const tenant_settings_service_1 = require("./tenant-settings.service");
const tenant_settings_dto_1 = require("./dto/tenant-settings.dto");
let TenantSettingsController = class TenantSettingsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    get() {
        return this.svc.get();
    }
    patch(body, u) {
        return this.svc.patch(body, u.sub);
    }
    browserTimeZone(body, u) {
        return this.svc.fillBrowserTimeZone(body.time_zone, u.sub);
    }
    uploadLogo(file, u) {
        return this.svc.uploadLogo(file, u.sub);
    }
    async logo(res) {
        const buf = await this.svc.logoImage();
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=300' });
        res.end(buf);
    }
    async removeLogo(u) {
        await this.svc.removeLogo(u.sub);
    }
};
exports.TenantSettingsController = TenantSettingsController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'Fetch tenant master settings' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], TenantSettingsController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)(),
    (0, swagger_1.ApiOperation)({ summary: 'Update tenant master settings' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [tenant_settings_dto_1.UpdateTenantSettingsDto, Object]),
    __metadata("design:returntype", void 0)
], TenantSettingsController.prototype, "patch", null);
__decorate([
    (0, common_1.Post)('browser-time-zone'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Save the admin browser time zone, only while the workspace zone is still unset (OP174)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [tenant_settings_dto_1.BrowserTimeZoneDto, Object]),
    __metadata("design:returntype", void 0)
], TenantSettingsController.prototype, "browserTimeZone", null);
__decorate([
    (0, common_1.Post)('logo'),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('tenantLogo', {
        label: 'The logo',
        accept: (mt) => mt === 'image/png' || mt === 'image/svg+xml',
        typeMessage: 'The logo must be a PNG or SVG file.',
    })),
    (0, swagger_1.ApiOperation)({
        summary: 'Upload the tenant branding logo (PNG or SVG; size limit from the platform settings, LF83)',
    }),
    __param(0, (0, common_1.UploadedFile)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], TenantSettingsController.prototype, "uploadLogo", null);
__decorate([
    (0, common_1.Get)('logo.png'),
    (0, swagger_1.ApiOperation)({ summary: 'Serve the tenant branding logo' }),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], TenantSettingsController.prototype, "logo", null);
__decorate([
    (0, common_1.Delete)('logo'),
    (0, common_1.HttpCode)(204),
    (0, swagger_1.ApiOperation)({ summary: 'Remove the tenant branding logo' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], TenantSettingsController.prototype, "removeLogo", null);
exports.TenantSettingsController = TenantSettingsController = __decorate([
    (0, swagger_1.ApiTags)('tenant-settings'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin/tenant-settings'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    __metadata("design:paramtypes", [tenant_settings_service_1.TenantSettingsService])
], TenantSettingsController);
//# sourceMappingURL=tenant-settings.controller.js.map