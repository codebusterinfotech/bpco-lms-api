// src/modules/certificates/certificate-admin.service.ts
import { Injectable, BadRequestException, ConflictException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import sharp from 'sharp';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { CertificatePdfService } from './certificate-pdf.service';
import { formatBytes } from '../../common/upload-limits';
import { workspaceTimeZone } from '../../common/workspace-time-zone';
import { UploadLimitsService } from '../workspace/upload-limits.service';
import { getTenantSchemaOrThrow } from '../../common/context/async-context';
import { CertificateRequestsService } from './certificate-requests.service';
import { CertificateRetryService } from './certificate-retry.service';
import { AuditService } from '../../common/services/audit.service';

const SIG_BASE = '/api/v1/admin/certificate-signatories';

@Injectable()
export class CertificateAdminService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly pdf: CertificatePdfService,
    private readonly requests: CertificateRequestsService,
    private readonly retry: CertificateRetryService,
    private readonly uploadLimits: UploadLimitsService,
    private readonly audit: AuditService,
  ) {}

  /** OP71: before/after of only the fields that changed; null when nothing did. */
  private changed(before: Record<string, unknown>, after: Record<string, unknown>, keys: string[]) {
    const diff = keys.filter((k) => String(before[k] ?? '') !== String(after[k] ?? ''));
    if (!diff.length) return null;
    return { before: Object.fromEntries(diff.map((k) => [k, before[k] ?? null])), after: Object.fromEntries(diff.map((k) => [k, after[k] ?? null])) };
  }

  private async signatoryName(m: EntityManager, id: string | null): Promise<string | null> {
    if (!id) return null;
    return ((await m.query(`SELECT full_name FROM certificate_signatories WHERE id = $1`, [id]))[0]?.full_name as string) ?? null;
  }

  /** Throws 403 feature_disabled when the tenant flag is off. */
  private async assertEnabled(m: EntityManager): Promise<void> {
    const schema = (await m.query(`SELECT current_schema() s`))[0].s as string;
    const t = (await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = $1`, [schema]))[0];
    if (t && t.certificates_enabled === false) {
      throw new ForbiddenException({ error: { code: 'feature_disabled', message: 'Certificates are disabled for this workspace.' } });
    }
  }

  // ---- templates (§1) --------------------------------------------------------

  async getTemplate() {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      return this.templateDto(m);
    });
  }

  /** Tenant branding logo key (Settings → Branding), for the live preview render. */
  /** OP224: the workspace time zone, for the dates on the template preview. */
  async timeZone(): Promise<string> {
    return this.tenantDb.runInTenant((m) => workspaceTimeZone(m));
  }

  async brandingLogoKey(): Promise<string | null> {
    return this.tenantDb.runInTenant(async (m) => {
      const r = (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0];
      return (r?.k as string | null) ?? null;
    });
  }

  private async templateDto(m: EntityManager) {
    let t = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
    if (!t) {
      // Lazy-create the single template row for tenants provisioned before M6.
      const schema = (await m.query(`SELECT current_schema() s`))[0].s as string;
      const tenantId = (await m.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [schema]))[0]?.id;
      if (tenantId) {
        await m.query(`INSERT INTO certificate_templates (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`, [tenantId]);
        t = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
      }
    }
    if (!t) throw new BadRequestException({ error: { code: 'template_not_configured', message: 'No certificate template configured.' } });
    let defaultSig = null;
    if (t.default_signatory_id) {
      const s = (await m.query(`SELECT id, full_name, designation, signature_storage_key FROM certificate_signatories WHERE id = $1`, [t.default_signatory_id]))[0];
      if (s) defaultSig = { id: s.id, full_name: s.full_name, designation: s.designation, has_signature: !!s.signature_storage_key };
    }
    // Logo comes from tenant branding (Settings → Branding); the admin <img>
    // loads it through the cookie-authenticated settings endpoint.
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

  /**
   * Storage key of the default signatory's signature, for the live preview. Read
   * from the row rather than derived from the id: a key minted before the object
   * store was configured is a local path, and deriving would miss it.
   */
  async defaultSignatureKey(): Promise<string | null> {
    return this.tenantDb.runInTenant(async (m) => {
      const t = (await m.query(`SELECT default_signatory_id FROM certificate_templates LIMIT 1`))[0];
      if (!t?.default_signatory_id) return null;
      const s = (await m.query(`SELECT signature_storage_key FROM certificate_signatories WHERE id = $1`, [t.default_signatory_id]))[0];
      return s?.signature_storage_key ?? null;
    });
  }

  async patchTemplate(body: Record<string, unknown>) {
    const dto = await this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      const t = (await m.query(`SELECT * FROM certificate_templates LIMIT 1`))[0];
      if (!t) throw new BadRequestException({ error: { code: 'template_not_configured', message: 'No certificate template configured.' } });

      const sets: string[] = []; const params: unknown[] = [t.id];
      const add = (col: string, val: unknown) => { params.push(val); sets.push(`${col} = $${params.length}`); };

      if (body.title !== undefined) {
        const v = String(body.title).trim();
        if (v.length < 1 || v.length > 120) throw badField('title must be 1–120 chars.');
        add('title', v);
      }
      if (body.subtitle !== undefined) { if (String(body.subtitle).length > 200) throw badField('subtitle too long.'); add('subtitle', body.subtitle); }
      if (body.secondary_line !== undefined) { if (String(body.secondary_line ?? '').length > 200) throw badField('secondary_line too long.'); add('secondary_line', body.secondary_line); }
      if (body.primary_color_hex !== undefined) {
        if (!/^#[0-9A-Fa-f]{6}$/.test(String(body.primary_color_hex))) throw badField('primary_color_hex must be #RRGGBB.');
        add('primary_color_hex', body.primary_color_hex);
      }
      if (body.default_signatory_id !== undefined) {
        const sig = (await m.query(`SELECT id, archived_at FROM certificate_signatories WHERE id = $1`, [body.default_signatory_id]))[0];
        if (!sig) throw new BadRequestException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
        if (sig.archived_at) throw new BadRequestException({ error: { code: 'signatory_archived', message: 'Cannot set an archived signatory as default.' } });
        add('default_signatory_id', body.default_signatory_id);
        // Also mark it the is_default signatory for consistency.
        await m.query(`UPDATE certificate_signatories SET is_default = (id = $1) WHERE archived_at IS NULL`, [body.default_signatory_id]);
      }
      if (body.logo_url !== undefined) add('logo_url', body.logo_url);

      // Always bump version on any edit.
      sets.push(`version = version + 1`);
      await m.query(`UPDATE certificate_templates SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
      const now = (await m.query(`SELECT * FROM certificate_templates WHERE id = $1`, [t.id]))[0];
      const keys = ['title', 'subtitle', 'secondary_line', 'primary_color_hex', 'default_signatory'];
      const named = async (row: Record<string, unknown>) => ({ ...row, default_signatory: await this.signatoryName(m, row.default_signatory_id as string | null) });
      const diff = this.changed(await named(t), await named(now), keys);
      if (diff) {
        await this.audit.logWith(m, { action: 'certificate_template.updated', category: 'certificate', entityType: 'certificate_template', entityId: t.id, entityLabel: 'Certificate template', ...diff });
      }
      return this.templateDto(m);
    });
    // LF6: a new default signatory releases the waiting certificates.
    if (body.default_signatory_id !== undefined) this.retry.kick();
    return dto;
  }

  // ---- waiting certificates (LF6) --------------------------------------------

  /** Admin notice: certificates waiting for a signatory, failed on our side, and whether a run is issuing them now. */
  async waitingSummary(): Promise<{ waiting: number; failed: number; issuing: boolean }> {
    const counts = await this.tenantDb.runInTenant((m) => this.requests.counts(m));
    return { ...counts, issuing: this.retry.isRunning(getTenantSchemaOrThrow()) };
  }

  // ---- signatories (§2) ------------------------------------------------------

  async listSignatories(includeArchived: boolean) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      const where = includeArchived ? '' : 'WHERE archived_at IS NULL';
      const rows = await m.query(
        `SELECT s.*,
           (SELECT COUNT(*) FROM courses c WHERE c.certificate_signatory_override_id = s.id)::int refs,
           (SELECT COUNT(*) FROM certificates c WHERE c.signatory_id = s.id)::int issued
         FROM certificate_signatories s ${where} ORDER BY s.is_default DESC, s.full_name ASC`,
      );
      return { signatories: rows.map((s: Record<string, unknown>) => this.sigDto(s)) };
    });
  }

  private sigDto(s: Record<string, unknown>) {
    return {
      id: s.id, full_name: s.full_name, designation: s.designation,
      has_signature: !!s.signature_storage_key,
      signature_url: s.signature_storage_key ? `${SIG_BASE}/${s.id}/signature.png` : null,
      is_default: !!s.is_default, archived_at: s.archived_at ? new Date(s.archived_at as string).toISOString() : null,
      referenced_by_courses_count: Number(s.refs ?? 0), issued_certificates_count: Number(s.issued ?? 0),
    };
  }

  async createSignatory(body: Record<string, unknown>) {
    const dto = await this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      const fullName = String(body.full_name ?? '').trim();
      const designation = String(body.designation ?? '').trim();
      if (!fullName || fullName.length > 120) throw badField('full_name must be 1–120 chars.');
      if (!designation || designation.length > 120) throw badField('designation must be 1–120 chars.');
      await this.assertNotDuplicate(m, fullName, designation, null);
      const isDefault = body.is_default === true;
      const schema = (await m.query(`SELECT current_schema() s`))[0].s as string;
      const tenantId = (await m.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [schema]))[0].id;

      if (isDefault) await m.query(`UPDATE certificate_signatories SET is_default = false WHERE is_default = true AND archived_at IS NULL`);
      const row = (await m.query(
        `INSERT INTO certificate_signatories (tenant_id, full_name, designation, is_default)
         VALUES ($1,$2,$3,$4) RETURNING *`,
        [tenantId, fullName, designation, isDefault],
      ))[0];
      if (isDefault) await m.query(`UPDATE certificate_templates SET default_signatory_id = $1, updated_at = now()`, [row.id]);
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
    if (body.is_default === true) this.retry.kick();
    return dto;
  }

  async patchSignatory(id: string, body: Record<string, unknown>) {
    const dto = await this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      const sig = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1`, [id]))[0];
      if (!sig) throw new NotFoundException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });

      const sets: string[] = []; const params: unknown[] = [id];
      const add = (col: string, val: unknown) => { params.push(val); sets.push(`${col} = $${params.length}`); };
      if (body.full_name !== undefined) { const v = String(body.full_name).trim(); if (!v || v.length > 120) throw badField('full_name must be 1–120 chars.'); add('full_name', v); }
      if (body.designation !== undefined) { const v = String(body.designation).trim(); if (!v || v.length > 120) throw badField('designation must be 1–120 chars.'); add('designation', v); }
      if (body.full_name !== undefined || body.designation !== undefined) {
        const fullName = body.full_name !== undefined ? String(body.full_name) : String(sig.full_name);
        const designation = body.designation !== undefined ? String(body.designation) : String(sig.designation);
        await this.assertNotDuplicate(m, fullName, designation, id);
      }

      if (body.is_default === true) {
        await m.query(`UPDATE certificate_signatories SET is_default = false WHERE is_default = true AND archived_at IS NULL AND id <> $1`, [id]);
        add('is_default', true);
        await m.query(`UPDATE certificate_templates SET default_signatory_id = $1, updated_at = now()`, [id]);
      } else if (body.is_default === false && sig.is_default) {
        throw new BadRequestException({ error: { code: 'cannot_unset_last_default', message: 'Promote another signatory to default first.' } });
      }
      if (sets.length) await m.query(`UPDATE certificate_signatories SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
      const now = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1`, [id]))[0];
      const diff = this.changed(sig, now, ['full_name', 'designation', 'is_default']);
      if (diff) {
        await this.audit.logWith(m, { action: 'certificate_signatory.updated', category: 'certificate', entityType: 'certificate_signatory', entityId: id, entityLabel: now.full_name, ...diff });
      }
      return this.sigDtoWithCounts(m, id);
    });
    if (body.is_default === true) this.retry.kick();
    return dto;
  }

  async uploadSignature(id: string, file: { buffer: Buffer; mimetype: string; size: number } | undefined) {
    const maxBytes = await this.uploadLimits.bytes('signature'); // LF83
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      const sig = (await m.query(`SELECT id, full_name FROM certificate_signatories WHERE id = $1`, [id]))[0];
      if (!sig) throw new NotFoundException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
      if (!file) throw new BadRequestException({ error: { code: 'unsupported_signature_format', message: 'No file uploaded.' } });
      if (file.mimetype !== 'image/png') throw new BadRequestException({ error: { code: 'unsupported_signature_format', message: 'Signature must be a PNG.' } });
      if (file.size > maxBytes) throw new BadRequestException({ error: { code: 'signature_file_too_large', message: `Signature must be under ${formatBytes(maxBytes)}.` } });
      // SEC74: the type the browser claims is not enough; the file's own bytes must be a PNG.
      const meta = await sharp(file.buffer).metadata().catch(() => null);
      if (!meta || meta.format !== 'png') {
        throw new BadRequestException({ error: { code: 'unsupported_signature_format', message: 'Signature must be a PNG.' } });
      }
      if ((meta.width ?? 0) > 800 || (meta.height ?? 0) > 400) {
        throw new BadRequestException({ error: { code: 'signature_dimensions_exceeded', message: 'Signature must be at most 800×400 px.' } });
      }
      const path = await this.pdf.saveSignature(id, file.buffer);
      await m.query(`UPDATE certificate_signatories SET signature_storage_key = $2, signature_uploaded_at = now(), updated_at = now() WHERE id = $1`, [id, path]);
      await this.audit.logWith(m, { action: 'certificate_signatory.signature_uploaded', category: 'certificate', entityType: 'certificate_signatory', entityId: id, entityLabel: sig.full_name });
      return { id, signature_url: `${SIG_BASE}/${id}/signature.png`, uploaded_at: new Date().toISOString() };
    });
  }

  async signatureImage(id: string): Promise<Buffer> {
    return this.tenantDb.runInTenant(async (m) => {
      const sig = (await m.query(`SELECT signature_storage_key FROM certificate_signatories WHERE id = $1`, [id]))[0];
      const buf = sig?.signature_storage_key ? await this.pdf.read(sig.signature_storage_key) : null;
      if (!buf) throw new NotFoundException({ error: { code: 'signatory_not_found', message: 'No signature on file.' } });
      return buf;
    });
  }

  async archiveSignatory(id: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertEnabled(m);
      const sig = (await m.query(`SELECT * FROM certificate_signatories WHERE id = $1`, [id]))[0];
      if (!sig) throw new NotFoundException({ error: { code: 'signatory_not_found', message: 'Signatory not found.' } });
      if (sig.is_default) throw new BadRequestException({ error: { code: 'cannot_archive_default_signatory', message: 'Promote another signatory to default first.' } });

      const affected = (await m.query(`SELECT id FROM courses WHERE certificate_signatory_override_id = $1`, [id])).map((r: { id: string }) => r.id);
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

  /**
   * LF30: two active signatories in one workspace may not share a name + designation, so
   * the cards can be told apart when choosing who signs. Capitals, outer spaces and repeated
   * spaces are ignored. Archived signatories do not count; `exceptId` is the one being edited.
   * The query runs inside runInTenant, so only this workspace's signatories are compared.
   */
  private async assertNotDuplicate(m: EntityManager, fullName: string, designation: string, exceptId: string | null) {
    const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
    const clash = await m.query(
      `SELECT 1 FROM certificate_signatories
        WHERE archived_at IS NULL
          AND ($3::uuid IS NULL OR id <> $3::uuid)
          AND lower(regexp_replace(btrim(full_name), '\\s+', ' ', 'g')) = $1
          AND lower(regexp_replace(btrim(designation), '\\s+', ' ', 'g')) = $2
        LIMIT 1`,
      [norm(fullName), norm(designation), exceptId],
    );
    if (clash.length) {
      throw new ConflictException({ error: { code: 'signatory_duplicate', message: 'A signatory with this name and designation already exists. Edit that one instead.' } });
    }
  }

  private async sigDtoWithCounts(m: EntityManager, id: string) {
    const s = (await m.query(
      `SELECT s.*,
        (SELECT COUNT(*) FROM courses c WHERE c.certificate_signatory_override_id = s.id)::int refs,
        (SELECT COUNT(*) FROM certificates c WHERE c.signatory_id = s.id)::int issued
       FROM certificate_signatories s WHERE s.id = $1`, [id]))[0];
    return this.sigDto(s);
  }
}

function badField(message: string) { return new BadRequestException({ error: { code: 'validation_error', message } }); }
