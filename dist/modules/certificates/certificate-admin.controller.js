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
exports.CertificateAdminController = void 0;
const common_1 = require("@nestjs/common");
const limited_upload_interceptor_1 = require("../../common/interceptors/limited-upload.interceptor");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const certificate_admin_service_1 = require("./certificate-admin.service");
const certificate_issuer_service_1 = require("./certificate-issuer.service");
const certificate_pdf_service_1 = require("./certificate-pdf.service");
const certificate_admin_dto_1 = require("./dto/certificate-admin.dto");
let CertificateAdminController = class CertificateAdminController {
    svc;
    issuer;
    pdf;
    constructor(svc, issuer, pdf) {
        this.svc = svc;
        this.issuer = issuer;
        this.pdf = pdf;
    }
    getTemplate() { return this.svc.getTemplate(); }
    patchTemplate(body) { return this.svc.patchTemplate(body); }
    async preview(learner, course, res) {
        const tpl = await this.svc.getTemplate();
        const sig = tpl.default_signatory;
        const signatureKey = sig?.has_signature ? await this.svc.defaultSignatureKey() : null;
        const logoKey = tpl.logo_url ? await this.svc.brandingLogoKey() : null;
        const png = await this.pdf.renderPreviewPng({
            certificateIdText: 'CERT-PREVIEW-2026-000000',
            title: tpl.title,
            subtitle: tpl.subtitle,
            secondaryLine: tpl.secondary_line,
            learnerName: learner || 'Priya Sharma',
            courseTitle: course || 'Data Privacy and DPDPA',
            issuedAt: new Date(),
            expiresAt: null,
            signatoryName: sig?.full_name ?? null,
            signatoryDesignation: sig?.designation ?? null,
            signatureImagePath: signatureKey,
            logoImagePath: logoKey,
            primaryColorHex: tpl.primary_color_hex,
            tenantName: 'Preview',
            verificationUrl: this.issuer.verificationUrl('CERT-PREVIEW-2026-000000'),
            timeZone: await this.svc.timeZone(),
        });
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' });
        res.end(png);
    }
    waitingSummary() { return this.svc.waitingSummary(); }
    listSignatories(includeArchived) {
        return this.svc.listSignatories(includeArchived === 'true');
    }
    createSignatory(body) { return this.svc.createSignatory(body); }
    patchSignatory(id, body) { return this.svc.patchSignatory(id, body); }
    uploadSignature(id, file) { return this.svc.uploadSignature(id, file); }
    async signature(id, res) {
        const buf = await this.svc.signatureImage(id);
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' });
        res.end(buf);
    }
    archiveSignatory(id) { return this.svc.archiveSignatory(id); }
    reissue(id, body) {
        return this.issuer.reissue(id, body);
    }
    revoke(id, body, u) {
        return this.issuer.revoke(id, body, u.sub);
    }
};
exports.CertificateAdminController = CertificateAdminController;
__decorate([
    (0, common_1.Get)('certificate-templates'),
    (0, swagger_1.ApiOperation)({ summary: 'Fetch tenant certificate template' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "getTemplate", null);
__decorate([
    (0, common_1.Patch)('certificate-templates'),
    (0, swagger_1.ApiOperation)({ summary: 'Update tenant certificate template' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [certificate_admin_dto_1.UpdateCertificateTemplateDto]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "patchTemplate", null);
__decorate([
    (0, common_1.Get)('certificate-templates/preview'),
    (0, swagger_1.ApiOperation)({ summary: 'Live template preview PNG' }),
    __param(0, (0, common_1.Query)('sample_learner_name')),
    __param(1, (0, common_1.Query)('sample_course_title')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], CertificateAdminController.prototype, "preview", null);
__decorate([
    (0, common_1.Get)('certificate-requests/summary'),
    (0, swagger_1.ApiOperation)({ summary: 'Certificates waiting for a signatory or failed, for the admin notice (LF6)' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "waitingSummary", null);
__decorate([
    (0, common_1.Get)('certificate-signatories'),
    (0, swagger_1.ApiOperation)({ summary: 'List signatories' }),
    __param(0, (0, common_1.Query)('include_archived')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "listSignatories", null);
__decorate([
    (0, common_1.Post)('certificate-signatories'),
    (0, swagger_1.ApiOperation)({ summary: 'Create signatory' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [certificate_admin_dto_1.CreateSignatoryDto]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "createSignatory", null);
__decorate([
    (0, common_1.Patch)('certificate-signatories/:id'),
    (0, swagger_1.ApiOperation)({ summary: 'Update signatory' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, certificate_admin_dto_1.UpdateSignatoryDto]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "patchSignatory", null);
__decorate([
    (0, common_1.Post)('certificate-signatories/:id/signature'),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('signature', {
        label: 'The signature image',
        accept: (mt) => mt === 'image/png',
        typeMessage: 'The signature must be a PNG file.',
    })),
    (0, swagger_1.ApiOperation)({
        summary: 'Upload signature PNG (size limit from the platform settings, LF83)',
    }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "uploadSignature", null);
__decorate([
    (0, common_1.Get)('certificate-signatories/:id/signature.png'),
    (0, swagger_1.ApiOperation)({ summary: 'Serve the signature PNG' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], CertificateAdminController.prototype, "signature", null);
__decorate([
    (0, common_1.Delete)('certificate-signatories/:id'),
    (0, swagger_1.ApiOperation)({ summary: 'Archive signatory' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "archiveSignatory", null);
__decorate([
    (0, common_1.Post)('certificates/:id/reissue'),
    (0, swagger_1.ApiOperation)({ summary: 'Re-issue a certificate' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, certificate_admin_dto_1.ReissueCertificateDto]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "reissue", null);
__decorate([
    (0, common_1.Post)('certificates/:id/revoke'),
    (0, swagger_1.ApiOperation)({ summary: 'Revoke a certificate' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, certificate_admin_dto_1.RevokeCertificateDto, Object]),
    __metadata("design:returntype", void 0)
], CertificateAdminController.prototype, "revoke", null);
exports.CertificateAdminController = CertificateAdminController = __decorate([
    (0, swagger_1.ApiTags)('certificates-admin'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    __metadata("design:paramtypes", [certificate_admin_service_1.CertificateAdminService,
        certificate_issuer_service_1.CertificateIssuerService,
        certificate_pdf_service_1.CertificatePdfService])
], CertificateAdminController);
//# sourceMappingURL=certificate-admin.controller.js.map