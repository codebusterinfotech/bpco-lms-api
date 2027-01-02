"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportsModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const enrolments_module_1 = require("../enrolments/enrolments.module");
const notifications_module_1 = require("../notifications/notifications.module");
const roles_guard_1 = require("../../common/guards/roles.guard");
const scope_service_1 = require("./scope.service");
const reports_controller_1 = require("./reports.controller");
const reports_service_1 = require("./reports.service");
const report_export_service_1 = require("./report-export.service");
const report_export_cleanup_service_1 = require("./report-export-cleanup.service");
const my_team_controller_1 = require("./my-team.controller");
const my_team_service_1 = require("./my-team.service");
const user_detail_controller_1 = require("./user-detail.controller");
const user_detail_service_1 = require("./user-detail.service");
const audit_service_1 = require("../../common/services/audit.service");
let ReportsModule = class ReportsModule {
};
exports.ReportsModule = ReportsModule;
exports.ReportsModule = ReportsModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, enrolments_module_1.EnrolmentsModule, notifications_module_1.NotificationsModule],
        controllers: [reports_controller_1.ReportsController, my_team_controller_1.MyTeamController, user_detail_controller_1.UserDetailController],
        providers: [scope_service_1.ScopeService, reports_service_1.ReportsService, report_export_service_1.ReportExportService, report_export_cleanup_service_1.ReportExportCleanupService, my_team_service_1.MyTeamService, user_detail_service_1.UserDetailService, roles_guard_1.RolesGuard, audit_service_1.AuditService],
        exports: [scope_service_1.ScopeService],
    })
], ReportsModule);
//# sourceMappingURL=reports.module.js.map