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
exports.NotificationSettingsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const notification_service_1 = require("./notification.service");
const notification_settings_dto_1 = require("./dto/notification-settings.dto");
let NotificationSettingsController = class NotificationSettingsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    list() {
        return this.svc.listSettings();
    }
    set(eventKey, body, u) {
        return this.svc.setSetting(eventKey, body.in_app_enabled, u.sub);
    }
};
exports.NotificationSettingsController = NotificationSettingsController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'Notice types the app sends, with the workspace on/off for each' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], NotificationSettingsController.prototype, "list", null);
__decorate([
    (0, common_1.Patch)(':eventKey'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Switch one notice type on or off for the workspace (mandatory types stay on)' }),
    __param(0, (0, common_1.Param)('eventKey')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, notification_settings_dto_1.SetNotificationSettingDto, Object]),
    __metadata("design:returntype", void 0)
], NotificationSettingsController.prototype, "set", null);
exports.NotificationSettingsController = NotificationSettingsController = __decorate([
    (0, swagger_1.ApiTags)('admin-notification-settings'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, common_1.Controller)('admin/notification-settings'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    __metadata("design:paramtypes", [notification_service_1.NotificationService])
], NotificationSettingsController);
//# sourceMappingURL=notification-settings.controller.js.map