"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificatesModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const notifications_module_1 = require("../notifications/notifications.module");
const roles_guard_1 = require("../../common/guards/roles.guard");
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const scope_service_1 = require("../reports/scope.service");
const certificate_id_service_1 = require("./certificate-id.service");
const certificate_pdf_service_1 = require("./certificate-pdf.service");
const audit_service_1 = require("../../common/services/audit.service");
const certificate_issuer_service_1 = require("./certificate-issuer.service");
const certificate_admin_service_1 = require("./certificate-admin.service");
const certificate_report_service_1 = require("./certificate-report.service");
const learner_certificates_service_1 = require("./learner-certificates.service");
const certificate_admin_controller_1 = require("./certificate-admin.controller");
const certificate_report_controller_1 = require("./certificate-report.controller");
const learner_certificates_controller_1 = require("./learner-certificates.controller");
const verify_controller_1 = require("./verify.controller");
const certificate_requests_service_1 = require("./certificate-requests.service");
const certificate_retry_service_1 = require("./certificate-retry.service");
const mail_service_1 = require("../../common/services/mail.service");
const team_alert_service_1 = require("../../common/services/team-alert.service");
let CertificatesModule = class CertificatesModule {
};
exports.CertificatesModule = CertificatesModule;
exports.CertificatesModule = CertificatesModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, notifications_module_1.NotificationsModule],
        controllers: [certificate_admin_controller_1.CertificateAdminController, certificate_report_controller_1.CertificateReportController, learner_certificates_controller_1.LearnerCertificatesController, verify_controller_1.VerifyController],
        providers: [
            scope_service_1.ScopeService,
            certificate_id_service_1.CertificateIdService,
            certificate_pdf_service_1.CertificatePdfService,
            bunny_storage_service_1.BunnyStorageService,
            certificate_issuer_service_1.CertificateIssuerService,
            certificate_requests_service_1.CertificateRequestsService,
            certificate_retry_service_1.CertificateRetryService,
            mail_service_1.MailService,
            team_alert_service_1.TeamAlertService,
            audit_service_1.AuditService,
            certificate_admin_service_1.CertificateAdminService,
            certificate_report_service_1.CertificateReportService,
            learner_certificates_service_1.LearnerCertificatesService,
            roles_guard_1.RolesGuard,
        ],
        exports: [certificate_issuer_service_1.CertificateIssuerService, certificate_requests_service_1.CertificateRequestsService, certificate_retry_service_1.CertificateRetryService],
    })
], CertificatesModule);
//# sourceMappingURL=certificates.module.js.map