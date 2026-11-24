// src/modules/certificates/learner-certificates.service.ts
import { Injectable, NotFoundException, ForbiddenException, GoneException } from '@nestjs/common';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { CertificatePdfService } from './certificate-pdf.service';
import { CertificateIssuerService } from './certificate-issuer.service';

const EFF = `CASE WHEN status='revoked' THEN 'revoked'
   WHEN expires_at IS NOT NULL AND expires_at < now() THEN 'expired' ELSE 'active' END`;

/** M6 §5 — learner certificate library + download/preview. */
@Injectable()
export class LearnerCertificatesService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly pdf: CertificatePdfService,
    private readonly issuer: CertificateIssuerService,
  ) {}

  async list(userId: string, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const params: unknown[] = [userId];
      const where = [`user_id = $1`, `certificate_id_text IS NOT NULL`];
      if (q.course_id) { params.push(q.course_id); where.push(`course_id = $${params.length}`); }
      if (q.status) {
        const wanted = String(q.status).split(',').map((s) => s.trim()).filter(Boolean);
        if (wanted.length) { params.push(wanted); where.push(`(${EFF}) = ANY($${params.length}::text[])`); }
      }
      const sort = String(q.sort ?? 'issued_at:desc') === 'issued_at:asc' ? 'ASC' : 'DESC';
      const rows = await m.query(
        `SELECT certificate_id_text, course_id, course_title_snapshot, issued_at, expires_at, storage_path, reissue_count,
                COALESCE(signatory_snapshot->>'full_name', signatory_name) signatory_name,
                COALESCE(signatory_snapshot->>'designation', signatory_title) signatory_title,
                (${EFF}) eff_status
         FROM certificates WHERE ${where.join(' AND ')} ORDER BY issued_at ${sort}`,
        params,
      );
      const counts = (await m.query(
        `SELECT (${EFF}) st, COUNT(*)::int n FROM certificates WHERE user_id = $1 AND certificate_id_text IS NOT NULL GROUP BY 1`,
        [userId],
      )) as Array<{ st: string; n: number }>;
      const byStatus = { active: 0, expired: 0, revoked: 0 } as Record<string, number>;
      for (const c of counts) byStatus[c.st] = Number(c.n);
      return {
        certificates: rows.map((r: Record<string, unknown>) => this.dto(r)),
        total: rows.length,
        counts_by_status: byStatus,
      };
    });
  }

  private dto(r: Record<string, unknown>) {
    const eff = r.eff_status as string;
    const expSoon = eff === 'active' && r.expires_at != null && new Date(r.expires_at as string).getTime() <= Date.now() + 30 * 86_400_000;
    const id = r.certificate_id_text as string;
    return {
      certificate_id_text: id, course_id: r.course_id, course_title: r.course_title_snapshot,
      issued_at: r.issued_at ? new Date(r.issued_at as string).toISOString() : null,
      expires_at: r.expires_at ? new Date(r.expires_at as string).toISOString() : null,
      status: eff, download_available: eff !== 'revoked' && !!r.storage_path,
      download_url_hint: `/learner/certificates/${id}/download`,
      preview_url_hint: `/learner/certificates/${id}/preview.png`,
      // OP114: the details page shows this server-drawn image (the one design). The number
      // changes on every re-issue so the browser's 1-day cache never shows an old drawing.
      preview_version: Number(r.reissue_count ?? 0),
      // OP114: from the stored signatory record (the old columns are empty on newer rows).
      signatory_name: (r.signatory_name as string | null) ?? null,
      signatory_title: (r.signatory_title as string | null) ?? null,
      // Absolute, environment-correct public verify URL (CERT_VERIFY_BASE_URL) —
      // same value printed on the PDF, so the button and certificate always agree.
      verification_url: this.issuer.verificationUrl(id),
      expires_soon: expSoon,
    };
  }

  /** Owner or tenant-admin may fetch the file. Manager/Instructor forbidden. */
  private async fetchOwned(certId: string, userId: string, roles: string[]) {
    return this.tenantDb.runInTenant(async (m) => {
      const c = (await m.query(
        `SELECT id, user_id, certificate_id_text, status, storage_path FROM certificates WHERE certificate_id_text = $1`,
        [certId],
      ))[0];
      if (!c) throw new NotFoundException({ error: { code: 'certificate_not_found', message: 'Certificate not found.' } });
      const isAdmin = roles.includes('tenant_admin') || roles.includes('super_admin');
      if (c.user_id !== userId && !isAdmin) {
        throw new ForbiddenException({ error: { code: 'certificate_not_found', message: 'Certificate not found.' } });
      }
      if (c.status === 'revoked') throw new GoneException({ error: { code: 'certificate_revoked', message: 'This certificate has been revoked and can no longer be downloaded.' } });
      return c;
    });
  }

  async download(certId: string, userId: string, roles: string[]): Promise<{ buffer: Buffer; filename: string } | { generating: true }> {
    const c = await this.fetchOwned(certId, userId, roles);
    const buf = c.storage_path ? await this.pdf.read(c.storage_path) : null;
    if (!buf) return { generating: true };
    return { buffer: buf, filename: `${c.certificate_id_text}.pdf` };
  }

  async preview(certId: string, userId: string, roles: string[]): Promise<{ buffer: Buffer } | { generating: true }> {
    const c = await this.fetchOwned(certId, userId, roles);
    const buf = await this.pdf.read(this.pdf.previewPath(c.certificate_id_text));
    if (!buf) return { generating: true };
    return { buffer: buf };
  }
}
