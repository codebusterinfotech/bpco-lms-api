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
exports.VerifyController = void 0;
const rate_limit_1 = require("../../common/rate-limit/rate-limit");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const swagger_1 = require("@nestjs/swagger");
const certificate_pdf_service_1 = require("./certificate-pdf.service");
const CERT_RE = /^CERT-[A-Z0-9]{3,6}-[0-9]{4}-(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}|[0-9]{6})$/;
const SCHEMA_RE = /^[a-z0-9_]+$/i;
const EXPIRING_SOON_DAYS = 30;
let VerifyController = class VerifyController {
    ds;
    pdf;
    constructor(ds, pdf) {
        this.ds = ds;
        this.pdf = pdf;
    }
    async verifyData(certId, res) {
        const { kind, d } = await this.lookup(certId);
        const status = kind === 'bad' ? 400 : kind === 'missing' ? 404 : 200;
        res.status(status).json({
            kind,
            cert_id: certId,
            preview_url: d && kind !== 'revoked' ? `/api/v1/verify/${certId}/preview.png` : null,
            details: d
                ? {
                    learner: d.learner,
                    course: d.course,
                    tenant: d.tenant,
                    signatory: d.signatory,
                    signatory_title: d.signatory_title,
                    issued_at: d.issued_at ? new Date(d.issued_at).toISOString() : null,
                    expires_at: d.expires_at ? new Date(d.expires_at).toISOString() : null,
                    revoked_at: d.revoked_at ? new Date(d.revoked_at).toISOString() : null,
                }
                : null,
        });
    }
    async lookup(certId) {
        if (!CERT_RE.test(certId))
            return { kind: 'bad', d: null };
        const idx = (await this.ds.query(`SELECT tenant_schema FROM public.certificate_verification_index WHERE certificate_id_text = $1`, [certId]))[0];
        if (!idx || !SCHEMA_RE.test(idx.tenant_schema))
            return { kind: 'missing', d: null };
        const row = (await this.ds.query(`SELECT learner_name_snapshot AS learner, course_title_snapshot AS course,
                tenant_name_snapshot AS tenant,
                COALESCE(signatory_name, signatory_snapshot->>'full_name') AS signatory,
                COALESCE(signatory_title, signatory_snapshot->>'designation') AS signatory_title,
                issued_at, expires_at, revoked_at, status
         FROM "${idx.tenant_schema}".certificates
         WHERE certificate_id_text = $1 LIMIT 1`, [certId]))[0];
        if (!row)
            return { kind: 'missing', d: null };
        const now = Date.now();
        const exp = row.expires_at ? new Date(row.expires_at).getTime() : null;
        const kind = row.status === 'revoked'
            ? 'revoked'
            : exp != null && exp < now
                ? 'expired'
                : exp != null && exp - now <= EXPIRING_SOON_DAYS * 86_400_000
                    ? 'expiring'
                    : 'valid';
        return { kind, d: row };
    }
    async previewImage(certId, res) {
        if (!CERT_RE.test(certId)) {
            res.status(404).end();
            return;
        }
        const idx = (await this.ds.query(`SELECT tenant_schema FROM public.certificate_verification_index WHERE certificate_id_text = $1`, [certId]))[0];
        if (!idx || !SCHEMA_RE.test(idx.tenant_schema)) {
            res.status(404).end();
            return;
        }
        const row = (await this.ds.query(`SELECT status FROM "${idx.tenant_schema}".certificates WHERE certificate_id_text = $1 LIMIT 1`, [certId]))[0];
        if (!row || row.status === 'revoked') {
            res.status(404).end();
            return;
        }
        const buf = await this.pdf.read(this.pdf.previewPath(certId));
        if (!buf) {
            res.status(404).end();
            return;
        }
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
        res.end(buf);
    }
};
exports.VerifyController = VerifyController;
__decorate([
    (0, common_1.Get)(':certId/data'),
    (0, swagger_1.ApiOperation)({ summary: 'Public certificate verification data (JSON, unauthenticated)' }),
    __param(0, (0, common_1.Param)('certId')),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], VerifyController.prototype, "verifyData", null);
__decorate([
    (0, common_1.Get)(':certId/preview.png'),
    (0, swagger_1.ApiOperation)({ summary: 'Public certificate preview PNG (unauthenticated)' }),
    __param(0, (0, common_1.Param)('certId')),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], VerifyController.prototype, "previewImage", null);
exports.VerifyController = VerifyController = __decorate([
    (0, swagger_1.ApiTags)('verify'),
    (0, common_1.Controller)('verify'),
    (0, rate_limit_1.RateLimit)('verify'),
    __param(0, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.DataSource,
        certificate_pdf_service_1.CertificatePdfService])
], VerifyController);
//# sourceMappingURL=verify.controller.js.map