"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsModule = void 0;
const notification_settings_controller_1 = require("./notification-settings.controller");
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const roles_guard_1 = require("../../common/guards/roles.guard");
const notification_service_1 = require("./notification.service");
const notifications_controller_1 = require("./notifications.controller");
const admin_notifications_controller_1 = require("./admin-notifications.controller");
let NotificationsModule = class NotificationsModule {
};
exports.NotificationsModule = NotificationsModule;
exports.NotificationsModule = NotificationsModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule],
        controllers: [notifications_controller_1.NotificationsController, admin_notifications_controller_1.AdminNotificationsController, notification_settings_controller_1.NotificationSettingsController],
        providers: [notification_service_1.NotificationService, roles_guard_1.RolesGuard],
        exports: [notification_service_1.NotificationService],
    })
], NotificationsModule);
//# sourceMappingURL=notifications.module.js.map