"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspaceModule = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const auth_module_1 = require("../auth/auth.module");
const workspace_status_controller_1 = require("./workspace-status.controller");
const workspace_limits_service_1 = require("./workspace-limits.service");
const workspace_control_service_1 = require("./workspace-control.service");
const mail_service_1 = require("../../common/services/mail.service");
const upload_limits_service_1 = require("./upload-limits.service");
const upload_limits_controller_1 = require("./upload-limits.controller");
const audit_service_1 = require("../../common/services/audit.service");
let WorkspaceModule = class WorkspaceModule {
};
exports.WorkspaceModule = WorkspaceModule;
exports.WorkspaceModule = WorkspaceModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, typeorm_1.TypeOrmModule.forFeature([tenant_entity_1.Tenant], 'default')],
        controllers: [workspace_status_controller_1.WorkspaceStatusController, upload_limits_controller_1.UploadLimitsController],
        providers: [workspace_limits_service_1.WorkspaceLimitsService, workspace_control_service_1.WorkspaceControlService, mail_service_1.MailService, upload_limits_service_1.UploadLimitsService, audit_service_1.AuditService],
        exports: [workspace_limits_service_1.WorkspaceLimitsService, workspace_control_service_1.WorkspaceControlService, upload_limits_service_1.UploadLimitsService],
    })
], WorkspaceModule);
//# sourceMappingURL=workspace.module.js.map