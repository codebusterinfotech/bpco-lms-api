"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EnrolmentsModule = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const auth_module_1 = require("../auth/auth.module");
const notifications_module_1 = require("../notifications/notifications.module");
const certificates_module_1 = require("../certificates/certificates.module");
const roles_guard_1 = require("../../common/guards/roles.guard");
const admin_enrolments_controller_1 = require("./admin-enrolments.controller");
const admin_enrolments_service_1 = require("./admin-enrolments.service");
const quiz_analytics_controller_1 = require("./quiz-analytics.controller");
const quiz_analytics_service_1 = require("./quiz-analytics.service");
const enrolment_rollup_service_1 = require("./enrolment-rollup.service");
const drip_service_1 = require("./drip.service");
const overdue_service_1 = require("./overdue.service");
const enrolment_expiry_service_1 = require("./enrolment-expiry.service");
const audit_service_1 = require("../../common/services/audit.service");
const audience_sync_service_1 = require("./audience-sync.service");
let EnrolmentsModule = class EnrolmentsModule {
};
exports.EnrolmentsModule = EnrolmentsModule;
exports.EnrolmentsModule = EnrolmentsModule = __decorate([
    (0, common_1.Module)({
        imports: [typeorm_1.TypeOrmModule.forFeature([tenant_entity_1.Tenant], 'default'), auth_module_1.AuthModule, notifications_module_1.NotificationsModule, certificates_module_1.CertificatesModule],
        controllers: [admin_enrolments_controller_1.AdminEnrolmentsController, quiz_analytics_controller_1.QuizAnalyticsController],
        providers: [
            admin_enrolments_service_1.AdminEnrolmentsService,
            quiz_analytics_service_1.QuizAnalyticsService,
            enrolment_rollup_service_1.EnrolmentRollupService,
            drip_service_1.DripService,
            overdue_service_1.OverdueService,
            audience_sync_service_1.AudienceSyncService,
            enrolment_expiry_service_1.EnrolmentExpiryService,
            roles_guard_1.RolesGuard,
            audit_service_1.AuditService,
        ],
        exports: [enrolment_rollup_service_1.EnrolmentRollupService, drip_service_1.DripService, admin_enrolments_service_1.AdminEnrolmentsService, audience_sync_service_1.AudienceSyncService],
    })
], EnrolmentsModule);
//# sourceMappingURL=enrolments.module.js.map