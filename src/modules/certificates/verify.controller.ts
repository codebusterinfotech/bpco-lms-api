// src/modules/certificates/verify.controller.ts
import { RateLimit } from '../../common/rate-limit/rate-limit';
import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CertificatePdfService } from './certificate-pdf.service';

// New IDs end in an 8-character random code (SEC49); IDs issued before end in a 6-digit number.
const CERT_RE = /^CERT-[A-Z0-9]{3,6}-[0-9]{4}-(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}|[0-9]{6})$/;
// tenant_schema comes from our own index, never user input — validated before interpolation.
const SCHEMA_RE = /^[a-z0-9_]+$/i;

type Kind = 'valid' | 'expiring' | 'expired' | 'revoked' | 'missing' | 'bad';

// Active certs within this window read as "Expiring soon" (mockup §state variants).
const EXPIRING_SOON_DAYS = 30;

interface CertDetails {
  learner: string;
  course: string;
  tenant: string | null;
  signatory: string | null;
  signatory_title: string | null;
  issued_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  status: string;
}

/**
 * M6 §6 — public certificate verification data for the learner app's /verify/<id> page: the
 * lookup (/data) and the preview image. Unauthenticated. OP35: the API's own HTML page was
 * linked from nowhere and is removed.
 */
@ApiTags('verify')
@Controller('verify')
@RateLimit('verify')
export class VerifyController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly pdf: CertificatePdfService,
  ) {}

  /**
   * Certificate lookup as JSON, for the learner app's public /verify/<id> page (the page printed
   * on certificates). Public + unauthenticated.
   */
  @Get(':certId/data')
  @ApiOperation({ summary: 'Public certificate verification data (JSON, unauthenticated)' })
  async verifyData(@Param('certId') certId: string, @Res() res: Response): Promise<void> {
    const { kind, d } = await this.lookup(certId);
    const status = kind === 'bad' ? 400 : kind === 'missing' ? 404 : 200;
    res.status(status).json({
      kind,
      cert_id: certId,
      // preview only when there's a record and it isn't revoked (mirrors the image endpoint).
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

  /**
   * Shared cross-tenant lookup: validate the ID, resolve the tenant from the
   * public index, load the frozen issue-time snapshot, and classify status
   * (revoked > expired > expiring-soon > active). No live PII joins.
   */
  private async lookup(certId: string): Promise<{ kind: Kind; d: CertDetails | null }> {
    if (!CERT_RE.test(certId)) return { kind: 'bad', d: null };

    const idx = (
      await this.ds.query(
        `SELECT tenant_schema FROM public.certificate_verification_index WHERE certificate_id_text = $1`,
        [certId],
      )
    )[0] as { tenant_schema: string } | undefined;
    if (!idx || !SCHEMA_RE.test(idx.tenant_schema)) return { kind: 'missing', d: null };

    const row = (
      await this.ds.query(
        `SELECT learner_name_snapshot AS learner, course_title_snapshot AS course,
                tenant_name_snapshot AS tenant,
                COALESCE(signatory_name, signatory_snapshot->>'full_name') AS signatory,
                COALESCE(signatory_title, signatory_snapshot->>'designation') AS signatory_title,
                issued_at, expires_at, revoked_at, status
         FROM "${idx.tenant_schema}".certificates
         WHERE certificate_id_text = $1 LIMIT 1`,
        [certId],
      )
    )[0] as CertDetails | undefined;
    if (!row) return { kind: 'missing', d: null };

    const now = Date.now();
    const exp = row.expires_at ? new Date(row.expires_at).getTime() : null;
    const kind: Kind =
      row.status === 'revoked'
        ? 'revoked'
        : exp != null && exp < now
          ? 'expired'
          : exp != null && exp - now <= EXPIRING_SOON_DAYS * 86_400_000
            ? 'expiring'
            : 'valid';
    return { kind, d: row };
  }

  /**
   * Public certificate preview image for the verify page. Serves the same
   * snapshot data the page shows; revoked certificates get no image — a revoked
   * cert must not keep rendering an official-looking artefact. Missing previews
   * (e.g. issued before durable storage) 404 and the page hides the block.
   */
  @Get(':certId/preview.png')
  @ApiOperation({ summary: 'Public certificate preview PNG (unauthenticated)' })
  async previewImage(@Param('certId') certId: string, @Res() res: Response): Promise<void> {
    if (!CERT_RE.test(certId)) { res.status(404).end(); return; }
    const idx = (
      await this.ds.query(
        `SELECT tenant_schema FROM public.certificate_verification_index WHERE certificate_id_text = $1`,
        [certId],
      )
    )[0] as { tenant_schema: string } | undefined;
    if (!idx || !SCHEMA_RE.test(idx.tenant_schema)) { res.status(404).end(); return; }
    const row = (
      await this.ds.query(
        `SELECT status FROM "${idx.tenant_schema}".certificates WHERE certificate_id_text = $1 LIMIT 1`,
        [certId],
      )
    )[0] as { status: string } | undefined;
    if (!row || row.status === 'revoked') { res.status(404).end(); return; }
    const buf = await this.pdf.read(this.pdf.previewPath(certId));
    if (!buf) { res.status(404).end(); return; }
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
    res.end(buf);
  }
}
