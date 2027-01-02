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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificateAdminService = void 0;
const common_1 = require("@nestjs/common");
const sharp_1 = __importDefault(require("sharp"));
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const certificate_pdf_service_1 = require("./certificate-pdf.service");
const upload_limits_1 = require("../../common/upload-limits");
const workspace_time_zone_1 = require("../../common/workspace-time-zone");
const upload_limits_service_1 = require("../workspace/upload-limits.service");
const async_context_1 = require("../../common/context/async-context");
const certificate_requests_service_1 = require("./certificate-requests.service");
const certificate_retry_service_1 = require("./certificate-retry.service");
const audit_service_1 = require("../../common/services/audit.service");
const SIG_BASE = '/api/v1/admin/certificate-signatories';
let CertificateAdminService = class CertificateAdminService {
    tenantDb;
    pdf;
    requests;
    retry;
    uploadLimits;
    audit;
    constructor(tenantDb, pdf, requests, retry, uploadLimits, audit) {
        this.tenantDb = tenantDb;
        this.pdf = pdf;
        this.requests = requests;
        this.retry = retry;
        this.uploadLimits = uploadLimits;
        this.audit = audit;
    }
    changed(before, after, keys) {
        const diff = keys.filter((k) => String(before[k] ?? '') !== String(after[k] ?? ''));
        if (!diff.length)
            return null;
        return { before: Object.fromEntries(diff.map((k) => [k, before[k] ?? null])), after: Object.fromEntries(diff.map((k) => [k, after[k] ?? null])) };
    }
    async signatoryName(m, id) {
        if (!id)
            return null;
        return (await m.query(`SELECT full_name FROM certificate_signatories WHERE id = $1`, [id]))[0]?.full_name ?? null;
    }
    async assertEnabled(m) {
        const schema = (await m.query(`SELECT current_schema() s`))[0].s;
        const t = (await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = $1`, [schema]))[0];
        if (t && t.certificates_enabled === false) {
            throw new common_1.ForbiddenException({ error: { code: 'feature_disabled', message: 'Certificates are disabled for this workspace.' } });
        }
    }
    async getTemplate() {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            return this.templateDto(m);
        });
    }
    async timeZone() {
        return this.tenantDb.runInTenant((m) => (0, workspace_time_zone_1.workspaceTimeZone)(m));
    }
    async brandingLogoKey() {
        return this.tenantDb.runInTenant(async (m) => {
            const r = (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0];
            return r?.k ?? null;
        });
    }
    async templateDto(m) {
        let t = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
        if (!t) {
            const schema = (await m.query(`SELECT current_schema() s`))[0].s;
            const tenantId = (await m.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [schema]))[0]?.id;
            if (tenantId) {
                await m.query(`INSERT INTO certificate_templates (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`, [tenantId]);
                t = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
            }
        }
        if (!t)
            throw new common_1.BadRequestException({ error: { code: 'template_not_configured', message: 'No certificate template configured.' } });
        let defaultSig = null;
        if (t.default_signatory_id) {
            const s = (await m.query(`SELECT id, full_name, designation, signature_storage_key FROM certificate_signatories WHERE id = $1`, [t.default_signatory_id]))[0];
            if (s)
                defaultSig = { id: s.id, full_name: s.full_name, designation: s.designation, has_signature: !!s.signature_storage_key };
        }
        const logoKey = (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0]?.k ?? null;
        return {
            id: t.id, title: t.title, subtitle: t.subtitle, secondary_line: t.secondary_line,
            default_signatory: defaultSig,
            logo_url: logoKey ? '/api/v1/admin/tenant-settings/logo.png' : null,
            primary_color_hex: t.primary_color_hex,
            version: t.version, preview_url_hint: '/admin/certificate-templates/preview',
            updated_at: t.updated_at ? new Date(t.updated_at).toISOString() : null,
        };
    }
    async defaultSignatureKey() {
        return this.tenantDb.runInTenant(async (m) => {
            const t = (await m.query(`SELECT default_signatory_id FROM certificate_templates LIMIT 1`))[0];
            if (!t?.default_signatory_id)
                return null;
            const s = (await m.query(`SELECT signature_storage_key FROM certificate_signatories WHERE id = $1`, [t.default_signatory_id]))[0];
            return s?.signature_storage_key ?? null;
        });
    }
    async patchTemplate(body) {
        const dto = await this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            const t = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
            if (!t)
                throw new common_1.BadRequestException({ error: { code: 'template_not_configured', message: 'No certificate template configured.' } });
            const sets = [];
            const params = [t.id];
            const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
            if (body.title !== undefined) {
                const v = String(body.title).trim();
                if (v.length < 1 || v.length > 120)
                    throw badField('title must be 1–120 chars.');
                add('title', v);
            }
            if (body.subtitle !== undefined) {
                if (String(body.subtitle).length > 200)
                    throw badField('subtitle too long.');
                add('subtitle', body.subtitle);
            }
            if (body.secondary_line !== undefined) {
                if (String(body.secondary_line ?? '').length > 200)
                    throw badField('secondary_line too long.');
                add('secondary_line', body.secondary_line);
            }
            if (body.primary_color_hex !== undefined) {
                if (!/^#[0-9A-Fa-f]{6}$/.test(String(body.primary_color_hex)))
                    throw badField('primary_color_hex must be #RRGGBB.');
                add('primary_color_hex', body.primary_color_hex);
            }
            if (body.default_signatory_id !== undefined) {
                const sig = (await m.query(`SELECT id, archived_at FROM certificate_signatories WHERE id = $1`, [body.default_signatory_id]))[0];
                if (!sig)
                    throw new common_1.BadRequestException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
                if (sig.archived_at)
                    throw new common_1.BadRequestException({ error: { code: 'signatory_archived', message: 'Cannot set an archived signatory as default.' } });
                add('default_signatory_id', body.default_signatory_id);
                await m.query(`UPDATE certificate_signatories SET is_default = (id = $1) WHERE archived_at IS NULL`, [body.default_signatory_id]);
            }
            if (body.logo_url !== undefined)
                add('logo_url', body.logo_url);
            sets.push(`version = version + 1`);
            await m.query(`UPDATE certificate_templates SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
            const now = (await m.query(`SELECT * FROM certificate_templates WHERE id = $1`, [t.id]))[0];
            const keys = ['title', 'subtitle', 'secondary_line', 'primary_color_hex', 'default_signatory'];
            const named = async (row) => ({ ...row, default_signatory: await this.signatoryName(m, row.default_signatory_id) });
            const diff = this.changed(await named(t), await named(now), keys);
            if (diff) {
                await this.audit.logWith(m, { action: 'certificate_template.updated', category: 'certificate', entityType: 'certificate_template', entityId: t.id, entityLabel: 'Certificate template', ...diff });
            }
            return this.templateDto(m);
        });
        if (body.default_signatory_id !== undefined)
            this.retry.kick();
        return dto;
    }
    async waitingSummary() {
        const counts = await this.tenantDb.runInTenant((m) => this.requests.counts(m));
        return { ...counts, issuing: this.retry.isRunning((0, async_context_1.getTenantSchemaOrThrow)()) };
    }
    async listSignatories(includeArchived) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            const where = includeArchived ? '' : 'WHERE archived_at IS NULL';
            const rows = await m.query(`SELECT s.*,
           (SELECT COUNT(*) FROM courses c WHERE c.certificate_signatory_override_id = s.id)::int refs,
           (SELECT COUNT(*) FROM certificates c WHERE c.signatory_id = s.id)::int issued
         FROM certificate_signatories s ${where} ORDER BY s.is_default DESC, s.full_name ASC`);
            return { signatories: rows.map((s) => this.sigDto(s)) };
        });
    }
    sigDto(s) {
        return {
            id: s.id, full_name: s.full_name, designation: s.designation,
            has_signature: !!s.signature_storage_key,
            signature_url: s.signature_storage_key ? `${SIG_BASE}/${s.id}/signature.png` : null,
            is_default: !!s.is_default, archived_at: s.archived_at ? new Date(s.archived_at).toISOString() : null,
            referenced_by_courses_count: Number(s.refs ?? 0), issued_certificates_count: Number(s.issued ?? 0),
        };
    }
    async createSignatory(body) {
        const dto = await this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            const fullName = String(body.full_name ?? '').trim();
            const designation = String(body.designation ?? '').trim();
            if (!fullName || fullName.length > 120)
                throw badField('full_name must be 1–120 chars.');
            if (!designation || designation.length > 120)
                throw badField('designation must be 1–120 chars.');
            await this.assertNotDuplicate(m, fullName, designation, null);
            const isDefault = body.is_default === true;
            const schema = (await m.query(`SELECT current_schema() s`))[0].s;
            const tenantId = (await m.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [schema]))[0].id;
            if (isDefault)
                await m.query(`UPDATE certificate_signatories SET is_default = false WHERE is_default = true AND archived_at IS NULL`);
            const row = (await m.query(`INSERT INTO certificate_signatories (tenant_id, full_name, designation, is_default)
         VALUES ($1,$2,$3,$4) RETURNING *`, [tenantId, fullName, designation, isDefault]))[0];
            if (isDefault)
                await m.query(`UPDATE certificate_templates SET default_signatory_id = $1, updated_at = now()`, [row.id]);
            await this.audit.logWith(m, {
                action: 'certificate_signatory.added',
                category: 'certificate',
                entityType: 'certificate_signatory',
                entityId: row.id,
                entityLabel: fullName,
                after: { full_name: fullName, designation, is_default: isDefault },
            });
            return this.sigDtoWithCounts(m, row.id);
        });
        if (body.is_default === true)
            this.retry.kick();
        return dto;
    }
    async patchSignatory(id, body) {
        const dto = await this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            const sig = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1`, [id]))[0];
            if (!sig)
                throw new common_1.NotFoundException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
            const sets = [];
            const params = [id];
            const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
            if (body.full_name !== undefined) {
                const v = String(body.full_name).trim();
                if (!v || v.length > 120)
                    throw badField('full_name must be 1–120 chars.');
                add('full_name', v);
            }
            if (body.designation !== undefined) {
                const v = String(body.designation).trim();
                if (!v || v.length > 120)
                    throw badField('designation must be 1–120 chars.');
                add('designation', v);
            }
            if (body.full_name !== undefined || body.designation !== undefined) {
                const fullName = body.full_name !== undefined ? String(body.full_name) : String(sig.full_name);
                const designation = body.designation !== undefined ? String(body.designation) : String(sig.designation);
                await this.assertNotDuplicate(m, fullName, designation, id);
            }
            if (body.is_default === true) {
                await m.query(`UPDATE certificate_signatories SET is_default = false WHERE is_default = true AND archived_at IS NULL AND id <> $1`, [id]);
                add('is_default', true);
                await m.query(`UPDATE certificate_templates SET default_signatory_id = $1, updated_at = now()`, [id]);
            }
            else if (body.is_default === false && sig.is_default) {
                throw new common_1.BadRequestException({ error: { code: 'cannot_unset_last_default', message: 'Promote another signatory to default first.' } });
            }
            if (sets.length)
                await m.query(`UPDATE certificate_signatories SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
            const now = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1`, [id]))[0];
            const diff = this.changed(sig, now, ['full_name', 'designation', 'is_default']);
            if (diff) {
                await this.audit.logWith(m, { action: 'certificate_signatory.updated', category: 'certificate', entityType: 'certificate_signatory', entityId: id, entityLabel: now.full_name, ...diff });
            }
            return this.sigDtoWithCounts(m, id);
        });
        if (body.is_default === true)
            this.retry.kick();
        return dto;
    }
    async uploadSignature(id, file) {
        const maxBytes = await this.uploadLimits.bytes('signature');
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            const sig = (await m.query(`SELECT id, full_name FROM certificate_signatories WHERE id = $1`, [id]))[0];
            if (!sig)
                throw new common_1.NotFoundException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
            if (!file)
                throw new common_1.BadRequestException({ error: { code: 'unsupported_signature_format', message: 'No file uploaded.' } });
            if (file.mimetype !== 'image/png')
                throw new common_1.BadRequestException({ error: { code: 'unsupported_signature_format', message: 'Signature must be a PNG.' } });
            if (file.size > maxBytes)
                throw new common_1.BadRequestException({ error: { code: 'signature_file_too_large', message: `Signature must be under ${(0, upload_limits_1.formatBytes)(maxBytes)}.` } });
            const meta = await (0, sharp_1.default)(file.buffer).metadata().catch(() => null);
            if (!meta || meta.format !== 'png') {
                throw new common_1.BadRequestException({ error: { code: 'unsupported_signature_format', message: 'Signature must be a PNG.' } });
            }
            if ((meta.width ?? 0) > 800 || (meta.height ?? 0) > 400) {
                throw new common_1.BadRequestException({ error: { code: 'signature_dimensions_exceeded', message: 'Signature must be at most 800×400 px.' } });
            }
            const path = await this.pdf.saveSignature(id, file.buffer);
            await m.query(`UPDATE certificate_signatories SET signature_storage_key = $2, signature_uploaded_at = now(), updated_at = now() WHERE id = $1`, [id, path]);
            await this.audit.logWith(m, { action: 'certificate_signatory.signature_uploaded', category: 'certificate', entityType: 'certificate_signatory', entityId: id, entityLabel: sig.full_name });
            return { id, signature_url: `${SIG_BASE}/${id}/signature.png`, uploaded_at: new Date().toISOString() };
        });
    }
    async signatureImage(id) {
        return this.tenantDb.runInTenant(async (m) => {
            const sig = (await m.query(`SELECT signature_storage_key FROM certificate_signatories WHERE id = $1`, [id]))[0];
            const buf = sig?.signature_storage_key ? await this.pdf.read(sig.signature_storage_key) : null;
            if (!buf)
                throw new common_1.NotFoundException({ error: { code: 'signatory_not_found', message: 'No signature on file.' } });
            return buf;
        });
    }
    async archiveSignatory(id) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertEnabled(m);
            const sig = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1`, [id]))[0];
            if (!sig)
                throw new common_1.NotFoundException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
            if (sig.is_default)
                throw new common_1.BadRequestException({ error: { code: 'cannot_archive_default_signatory', message: 'Promote another signatory to default first.' } });
            const affected = (await m.query(`SELECT id FROM courses WHERE certificate_signatory_override_id = $1`, [id])).map((r) => r.id);
            await m.query(`UPDATE certificate_signatories SET archived_at = now(), updated_at = now() WHERE id = $1`, [id]);
            await this.audit.logWith(m, {
                action: 'certificate_signatory.removed',
                category: 'certificate',
                entityType: 'certificate_signatory',
                entityId: id,
                entityLabel: sig.full_name,
                details: affected.length ? { courses_using_it: affected.length } : undefined,
            });
            return { id, archived_at: new Date().toISOString(), affected_course_overrides: affected };
        });
    }
    async assertNotDuplicate(m, fullName, designation, exceptId) {
        const norm = (v) => v.trim().replace(/\s+/g, ' ').toLowerCase();
        const clash = await m.query(`SELECT 1 FROM certificate_signatories
        WHERE archived_at IS NULL
          AND ($3::uuid IS NULL OR id <> $3::uuid)
          AND lower(regexp_replace(btrim(full_name), '\\s+', ' ', 'g')) = $1
          AND lower(regexp_replace(btrim(designation), '\\s+', ' ', 'g')) = $2
        LIMIT 1`, [norm(fullName), norm(designation), exceptId]);
        if (clash.length) {
            throw new common_1.ConflictException({ error: { code: 'signatory_duplicate', message: 'A signatory with this name and designation already exists. Edit that one instead.' } });
        }
    }
    async sigDtoWithCounts(m, id) {
        const s = (await m.query(`SELECT s.*,
        (SELECT COUNT(*) FROM courses c WHERE c.certificate_signatory_override_id = s.id)::int refs,
        (SELECT COUNT(*) FROM certificates c WHERE c.signatory_id = s.id)::int issued
       FROM certificate_signatories s WHERE s.id = $1`, [id]))[0];
        return this.sigDto(s);
    }
};
exports.CertificateAdminService = CertificateAdminService;
exports.CertificateAdminService = CertificateAdminService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        certificate_pdf_service_1.CertificatePdfService,
        certificate_requests_service_1.CertificateRequestsService,
        certificate_retry_service_1.CertificateRetryService,
        upload_limits_service_1.UploadLimitsService,
        audit_service_1.AuditService])
], CertificateAdminService);
function badField(message) { return new common_1.BadRequestException({ error: { code: 'validation_error', message } }); }
//# sourceMappingURL=certificate-admin.service.js.map