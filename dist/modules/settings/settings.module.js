"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SettingsModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const roles_guard_1 = require("../../common/guards/roles.guard");
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const tenant_settings_controller_1 = require("./tenant-settings.controller");
const tenant_settings_service_1 = require("./tenant-settings.service");
const audit_service_1 = require("../../common/services/audit.service");
let SettingsModule = class SettingsModule {
};
exports.SettingsModule = SettingsModule;
exports.SettingsModule = SettingsModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule],
        controllers: [tenant_settings_controller_1.TenantSettingsController],
        providers: [tenant_settings_service_1.TenantSettingsService, bunny_storage_service_1.BunnyStorageService, roles_guard_1.RolesGuard, audit_service_1.AuditService],
        exports: [tenant_settings_service_1.TenantSettingsService],
    })
], SettingsModule);
//# sourceMappingURL=settings.module.js.map