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
Object.defineProperty(exports, "__esModule", { value: true });
exports.LearnerCertificatesService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const certificate_pdf_service_1 = require("./certificate-pdf.service");
const certificate_issuer_service_1 = require("./certificate-issuer.service");
const EFF = `CASE WHEN status='revoked' THEN 'revoked'
   WHEN expires_at IS NOT NULL AND expires_at < now() THEN 'expired' ELSE 'active' END`;
let LearnerCertificatesService = class LearnerCertificatesService {
    tenantDb;
    pdf;
    issuer;
    constructor(tenantDb, pdf, issuer) {
        this.tenantDb = tenantDb;
        this.pdf = pdf;
        this.issuer = issuer;
    }
    async list(userId, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const params = [userId];
            const where = [`user_id = $1`, `certificate_id_text IS NOT NULL`];
            if (q.course_id) {
                params.push(q.course_id);
                where.push(`course_id = $${params.length}`);
            }
            if (q.status) {
                const wanted = String(q.status).split(',').map((s) => s.trim()).filter(Boolean);
                if (wanted.length) {
                    params.push(wanted);
                    where.push(`(${EFF}) = ANY($${params.length}::text[])`);
                }
            }
            const sort = String(q.sort ?? 'issued_at:desc') === 'issued_at:asc' ? 'ASC' : 'DESC';
            const rows = await m.query(`SELECT certificate_id_text, course_id, course_title_snapshot, issued_at, expires_at, storage_path, reissue_count,
                COALESCE(signatory_snapshot->>'full_name', signatory_name) signatory_name,
                COALESCE(signatory_snapshot->>'designation', signatory_title) signatory_title,
                (${EFF}) eff_status
         FROM certificates WHERE ${where.join(' AND ')} ORDER BY issued_at ${sort}`, params);
            const counts = (await m.query(`SELECT (${EFF}) st, COUNT(*)::int n FROM certificates WHERE user_id = $1 AND certificate_id_text IS NOT NULL GROUP BY 1`, [userId]));
            const byStatus = { active: 0, expired: 0, revoked: 0 };
            for (const c of counts)
                byStatus[c.st] = Number(c.n);
            return {
                certificates: rows.map((r) => this.dto(r)),
                total: rows.length,
                counts_by_status: byStatus,
            };
        });
    }
    dto(r) {
        const eff = r.eff_status;
        const expSoon = eff === 'active' && r.expires_at != null && new Date(r.expires_at).getTime() <= Date.now() + 30 * 86_400_000;
        const id = r.certificate_id_text;
        return {
            certificate_id_text: id, course_id: r.course_id, course_title: r.course_title_snapshot,
            issued_at: r.issued_at ? new Date(r.issued_at).toISOString() : null,
            expires_at: r.expires_at ? new Date(r.expires_at).toISOString() : null,
            status: eff, download_available: eff !== 'revoked' && !!r.storage_path,
            download_url_hint: `/learner/certificates/${id}/download`,
            preview_url_hint: `/learner/certificates/${id}/preview.png`,
            preview_version: Number(r.reissue_count ?? 0),
            signatory_name: r.signatory_name ?? null,
            signatory_title: r.signatory_title ?? null,
            verification_url: this.issuer.verificationUrl(id),
            expires_soon: expSoon,
        };
    }
    async fetchOwned(certId, userId, roles) {
        return this.tenantDb.runInTenant(async (m) => {
            const c = (await m.query(`SELECT id, user_id, certificate_id_text, status, storage_path FROM certificates WHERE certificate_id_text = $1`, [certId]))[0];
            if (!c)
                throw new common_1.NotFoundException({ error: { code: 'certificate_not_found', message: 'Certificate not found.' } });
            const isAdmin = roles.includes('tenant_admin') || roles.includes('super_admin');
            if (c.user_id !== userId && !isAdmin) {
                throw new common_1.ForbiddenException({ error: { code: 'certificate_not_found', message: 'Certificate not found.' } });
            }
            if (c.status === 'revoked')
                throw new common_1.GoneException({ error: { code: 'certificate_revoked', message: 'This certificate has been revoked and can no longer be downloaded.' } });
            return c;
        });
    }
    async download(certId, userId, roles) {
        const c = await this.fetchOwned(certId, userId, roles);
        const buf = c.storage_path ? await this.pdf.read(c.storage_path) : null;
        if (!buf)
            return { generating: true };
        return { buffer: buf, filename: `${c.certificate_id_text}.pdf` };
    }
    async preview(certId, userId, roles) {
        const c = await this.fetchOwned(certId, userId, roles);
        const buf = await this.pdf.read(this.pdf.previewPath(c.certificate_id_text));
        if (!buf)
            return { generating: true };
        return { buffer: buf };
    }
};
exports.LearnerCertificatesService = LearnerCertificatesService;
exports.LearnerCertificatesService = LearnerCertificatesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        certificate_pdf_service_1.CertificatePdfService,
        certificate_issuer_service_1.CertificateIssuerService])
], LearnerCertificatesService);
//# sourceMappingURL=learner-certificates.service.js.map