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
exports.CertificateReportService = void 0;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const fs_1 = require("fs");
const path_1 = require("path");
const os_1 = require("os");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const scope_service_1 = require("../reports/scope.service");
const certificate_issuer_service_1 = require("./certificate-issuer.service");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const csv_1 = require("../../common/csv");
const audit_service_1 = require("../../common/services/audit.service");
const EXPORT_DIR = (0, path_1.join)((0, os_1.tmpdir)(), 'elevity-exports');
class Params {
    values = [];
    add(v) { this.values.push(v); return `$${this.values.length}`; }
}
let CertificateReportService = class CertificateReportService {
    tenantDb;
    scopeSvc;
    issuer;
    audit;
    constructor(tenantDb, scopeSvc, issuer, audit) {
        this.tenantDb = tenantDb;
        this.scopeSvc = scopeSvc;
        this.issuer = issuer;
        this.audit = audit;
    }
    scopeSql(scope, p) {
        if (scope.scope === 'manager_team')
            return `c.user_id = ANY(${p.add(scope.resolvedUserIds ?? [])}::uuid[])`;
        if (scope.scope === 'instructor_courses')
            return `c.course_id = ANY(${p.add(scope.resolvedCourseIds ?? [])}::uuid[])`;
        return 'TRUE';
    }
    effStatus = `CASE WHEN c.status = 'revoked' THEN 'revoked'
      WHEN c.expires_at IS NOT NULL AND c.expires_at < now() THEN 'expired' ELSE 'active' END`;
    buildWhere(scope, q, p) {
        const where = [this.scopeSql(scope, p), `c.certificate_id_text IS NOT NULL`];
        if (q.date_from)
            where.push(`c.issued_at >= ${p.add(q.date_from)}`);
        if (q.date_to)
            where.push(`c.issued_at <= ${p.add(String(q.date_to) + 'T23:59:59Z')}`);
        if (q.course_id)
            where.push(`c.course_id = ${p.add(q.course_id)}`);
        if (q.department_id)
            where.push(`u.department_id = ${p.add(q.department_id)}`);
        if (q.signatory_id)
            where.push(`c.signatory_id = ${p.add(q.signatory_id)}`);
        if (q.search) {
            const s = p.add(`%${q.search}%`);
            where.push(`(u.name ILIKE ${s} OR c.certificate_id_text ILIKE ${s})`);
        }
        if (q.status) {
            const wanted = String(q.status).split(',').map((s) => s.trim()).filter(Boolean);
            if (wanted.length) {
                const parts = wanted.map((w) => {
                    if (w === 'expiring_soon')
                        return `(${this.effStatus} = 'active' AND c.expires_at IS NOT NULL AND c.expires_at <= now() + interval '30 days')`;
                    return `${this.effStatus} = ${p.add(w)}`;
                });
                where.push(`(${parts.join(' OR ')})`);
            }
        }
        return where.join(' AND ');
    }
    sortSql(sort) {
        const map = {
            'issued_at:desc': 'c.issued_at DESC', 'issued_at:asc': 'c.issued_at ASC',
            'expires_at:asc': 'c.expires_at ASC NULLS LAST', 'learner_name:asc': 'u.name ASC', 'course_title:asc': 'c.course_title_snapshot ASC',
        };
        return map[String(sort ?? '')] ?? 'c.issued_at DESC';
    }
    async list(user, q) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(200, Math.max(1, Number(q.page_size) || 50));
            const p = new Params();
            const whereSql = this.buildWhere(scope, q, p);
            const from = `FROM certificates c JOIN users u ON u.id = c.user_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int n ${from} WHERE ${whereSql}`, p.values))[0].n);
            p.add(pageSize);
            p.add((page - 1) * pageSize);
            const rows = await m.query(`SELECT c.id, c.certificate_id_text, c.user_id, u.name learner_name, u.email_enc learner_email_enc,
                d.name department_name, c.course_id, c.course_title_snapshot, c.issued_at, c.expires_at,
                c.status, c.signatory_snapshot, c.reissue_count, c.storage_path, ${this.effStatus} eff_status
         ${from} LEFT JOIN departments d ON d.id = u.department_id
         WHERE ${whereSql} ORDER BY ${this.sortSql(q.sort)} LIMIT $${p.values.length - 1} OFFSET $${p.values.length}`, p.values);
            return {
                data: rows.map((r) => this.rowDto(r)),
                total, page, page_size: pageSize, scope: scope.scope, computed_at: new Date().toISOString(),
            };
        });
    }
    async allRows(user, q, cap = 100_000) {
        return this.tenantDb.runInTenant(async (m) => {
            const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
            const p = new Params();
            const whereSql = this.buildWhere(scope, q, p);
            p.add(cap + 1);
            const rows = await m.query(`SELECT c.certificate_id_text, u.name learner_name, u.email_enc learner_email_enc, c.course_title_snapshot,
                c.issued_at, c.expires_at, c.signatory_snapshot, c.reissue_count, c.status, ${this.effStatus} eff_status
         FROM certificates c JOIN users u ON u.id = c.user_id
         WHERE ${whereSql} ORDER BY c.issued_at DESC LIMIT $${p.values.length}`, p.values);
            const truncated = rows.length > cap;
            return {
                truncated,
                data: (truncated ? rows.slice(0, cap) : rows).map((r) => ({
                    'Certificate ID': r.certificate_id_text,
                    'Learner Name': r.learner_name,
                    'Learner Email': (0, email_crypto_1.decryptEmailSafe)(r.learner_email_enc),
                    'Course Title': r.course_title_snapshot,
                    'Issued (ISO)': r.issued_at ? new Date(r.issued_at).toISOString() : '',
                    'Expires (ISO)': r.expires_at ? new Date(r.expires_at).toISOString() : '',
                    'Status': r.eff_status,
                    'Signatory': r.signatory_snapshot?.full_name ?? '',
                    'Reissue Count': r.reissue_count,
                    'Verification URL': this.issuer.verificationUrl(r.certificate_id_text),
                })),
            };
        });
    }
    async createExport(user, filters) {
        return this.tenantDb.runInTenant(async (m) => {
            const id = (0, crypto_1.randomUUID)();
            const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
            const filename = `certificate-issuance-${stamp}.csv`;
            await m.query(`INSERT INTO report_exports (id, report_type, status, filters, filename, requested_by)
         VALUES ($1, 'certificate_issuance', 'pending', $2::jsonb, $3, $4)`, [id, JSON.stringify(filters ?? {}), filename, user.sub]);
            try {
                const { data, truncated } = await this.allRows(user, filters ?? {});
                const headers = ['Certificate ID', 'Learner Name', 'Learner Email', 'Course Title', 'Issued (ISO)', 'Expires (ISO)', 'Status', 'Signatory', 'Reissue Count', 'Verification URL'];
                const lines = [headers.map(csv_1.csvCell).join(',')];
                for (const r of data)
                    lines.push(headers.map((h) => (0, csv_1.csvCell)(r[h])).join(','));
                const csv = '﻿' + lines.join('\r\n') + '\r\n';
                await fs_1.promises.mkdir(EXPORT_DIR, { recursive: true });
                const filePath = (0, path_1.join)(EXPORT_DIR, `${id}.csv`);
                await fs_1.promises.writeFile(filePath, csv, 'utf8');
                await m.query(`UPDATE report_exports SET status='ready', row_count=$2, file_size_bytes=$3, truncated=$4,
             file_path=$5, completed_at=now(), expires_at=now() + interval '7 days' WHERE id=$1`, [id, data.length, Buffer.byteLength(csv, 'utf8'), truncated, filePath]);
                await this.audit.logWith(m, {
                    action: 'export.created',
                    category: 'export',
                    entityType: 'report_export',
                    entityId: id,
                    entityLabel: filename,
                    details: { report: 'certificate_issuance', rows: data.length, truncated, filters: filters ?? {} },
                });
            }
            catch (e) {
                await m.query(`UPDATE report_exports SET status='failed', error_code='worker_error', error_message=$2, completed_at=now() WHERE id=$1`, [id, e.message]);
            }
            return { export_id: id, status: 'queued', poll_url: `/admin/reports/exports/${id}` };
        });
    }
    rowDto(r) {
        const expSoon = r.eff_status === 'active' && r.expires_at != null && new Date(r.expires_at).getTime() <= Date.now() + 30 * 86_400_000;
        return {
            id: r.id, certificate_id_text: r.certificate_id_text,
            learner: { id: r.user_id, full_name: r.learner_name, email: (0, email_crypto_1.decryptEmailSafe)(r.learner_email_enc), avatar_url: null },
            department_name: r.department_name ?? null,
            course: { id: r.course_id, title: r.course_title_snapshot },
            issued_at: r.issued_at ? new Date(r.issued_at).toISOString() : null,
            expires_at: r.expires_at ? new Date(r.expires_at).toISOString() : null,
            expires_soon: expSoon,
            status: r.eff_status,
            signatory_name: r.signatory_snapshot?.full_name ?? null,
            reissue_count: Number(r.reissue_count ?? 0),
            verification_url: this.issuer.verificationUrl(r.certificate_id_text),
            download_available: r.eff_status !== 'revoked' && !!r.storage_path,
        };
    }
};
exports.CertificateReportService = CertificateReportService;
exports.CertificateReportService = CertificateReportService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        scope_service_1.ScopeService,
        certificate_issuer_service_1.CertificateIssuerService,
        audit_service_1.AuditService])
], CertificateReportService);
//# sourceMappingURL=certificate-report.service.js.map