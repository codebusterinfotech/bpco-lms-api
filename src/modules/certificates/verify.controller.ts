// src/modules/certificates/verify.controller.ts
import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CertificatePdfService } from './certificate-pdf.service';

const CERT_RE = /^CERT-[A-Z0-9]{3,6}-[0-9]{4}-[0-9]{6}$/;
// tenant_schema comes from our own index, never user input — validated before interpolation.
const SCHEMA_RE = /^[a-z0-9_]+$/i;

type Kind = 'valid' | 'expired' | 'revoked' | 'missing' | 'bad';

interface CertDetails {
  learner: string;
  course: string;
  tenant: string | null;
  signatory: string | null;
  issued_at: string;
  expires_at: string | null;
  status: string;
}

/** M6 §6 — public certificate verification page (HTML). Unauthenticated. */
@ApiTags('verify')
@Controller('verify')
export class VerifyController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly pdf: CertificatePdfService,
  ) {}

  @Get(':certId')
  @ApiOperation({ summary: 'Public certificate verification page (HTML)' })
  async verify(@Param('certId') certId: string, @Res() res: Response): Promise<void> {
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, max-age=60' });

    if (!CERT_RE.test(certId)) {
      res.status(400).send(this.page('bad', certId, null));
      return;
    }

    // 1) Cross-tenant public index → which tenant holds this cert.
    const idx = (
      await this.ds.query(
        `SELECT tenant_schema FROM public.certificate_verification_index WHERE certificate_id_text = $1`,
        [certId],
      )
    )[0] as { tenant_schema: string } | undefined;
    if (!idx || !SCHEMA_RE.test(idx.tenant_schema)) {
      res.status(404).send(this.page('missing', certId, null));
      return;
    }

    // 2) Issue-time snapshots from that tenant (frozen; no live PII joins).
    const row = (
      await this.ds.query(
        `SELECT learner_name_snapshot AS learner, course_title_snapshot AS course,
                tenant_name_snapshot AS tenant, signatory_snapshot->>'full_name' AS signatory,
                issued_at, expires_at, status
         FROM "${idx.tenant_schema}".certificates
         WHERE certificate_id_text = $1 LIMIT 1`,
        [certId],
      )
    )[0] as CertDetails | undefined;
    if (!row) {
      res.status(404).send(this.page('missing', certId, null));
      return;
    }

    // Effective status: revoked > expired > active (mirrors the reports service).
    const expired = !!row.expires_at && new Date(row.expires_at).getTime() < Date.now();
    const kind: Kind = row.status === 'revoked' ? 'revoked' : expired ? 'expired' : 'valid';
    res.status(200).send(this.page(kind, certId, row));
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

  private esc(s: unknown): string {
    return String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
    );
  }

  private fmtDate(d: string | null): string {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  private page(kind: Kind, certId: string, d: CertDetails | null): string {
    const meta: Record<Kind, { color: string; badge: string; icon: string; title: string; sub: string }> = {
      valid: { color: '#047857', badge: 'VERIFIED', icon: '&#10003;', title: 'Certificate verified', sub: 'This certificate has been confirmed as authentic.' },
      expired: { color: '#B45309', badge: 'EXPIRED', icon: '&#33;', title: 'Certificate expired', sub: 'This certificate is genuine, but its validity period has ended.' },
      revoked: { color: '#B91C1C', badge: 'REVOKED', icon: '&#10005;', title: 'Certificate revoked', sub: 'This certificate has been revoked by the issuer and is no longer valid.' },
      missing: { color: '#B91C1C', badge: 'NOT FOUND', icon: '?', title: 'Certificate not found', sub: 'No certificate with this ID was found in our records.' },
      bad: { color: '#B91C1C', badge: 'INVALID', icon: '?', title: 'Unrecognised certificate ID', sub: 'The certificate ID format is not recognised.' },
    };
    const m = meta[kind];

    const rows: Array<[string, string]> = [];
    if (d) {
      rows.push(['Learner', this.esc(d.learner)]);
      rows.push(['Course', this.esc(d.course)]);
      rows.push(['Issued on', this.fmtDate(d.issued_at)]);
      rows.push(['Valid until', d.expires_at ? this.fmtDate(d.expires_at) : 'No expiry']);
      const issuer = [d.signatory, d.tenant].filter(Boolean).map((x) => this.esc(x)).join(' &middot; ');
      if (issuer) rows.push(['Issued by', issuer]);
    }
    const details = rows.length
      ? `<div class="details">${rows
          .map(([k, v]) => `<div class="drow"><span class="dk">${k}</span><span class="dv">${v}</span></div>`)
          .join('')}</div>`
      : '';

    // The certificate itself (valid/expired only — never for revoked). Relative
    // src so it resolves both behind the public /verify/* rewrite and at the raw
    // /api/v1/verify/* path; onerror hides the block when no preview exists.
    const certImg =
      (kind === 'valid' || kind === 'expired') && d
        ? `<div class="certwrap"><img class="cert" src="${this.esc(certId)}/preview.png" alt="Certificate for ${this.esc(d.learner)}" loading="lazy" onerror="this.closest('.certwrap').style.display='none'"></div>`
        : '';

    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Certificate verification &middot; Elevity Hub</title>
<style>
:root{--c:${m.color}}
*{box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#F1F5F9;color:#0F172A;margin:0}
.bar{background:#0F172A;color:#fff;padding:14px 24px;font-weight:700;letter-spacing:.02em}
.dot{color:#38BDF8;margin-right:8px}
.wrap{max-width:520px;margin:56px auto;padding:0 20px}
.card{background:#fff;border:1px solid #E2E8F0;border-radius:18px;padding:36px 32px;box-shadow:0 8px 24px rgba(15,23,42,.06);text-align:center}
.ring{width:76px;height:76px;border-radius:50%;background:color-mix(in srgb,var(--c) 12%,#fff);color:var(--c);display:flex;align-items:center;justify-content:center;font-size:36px;font-weight:700;margin:0 auto 18px}
.badge{display:inline-block;padding:5px 13px;border-radius:999px;background:color-mix(in srgb,var(--c) 12%,#fff);color:var(--c);font-weight:700;font-size:12px;letter-spacing:.06em;margin-bottom:14px}
.title{font-size:21px;font-weight:700;margin:0 0 6px}
.sub{color:#64748B;font-size:14px;margin:0 auto;max-width:38ch}
.details{margin:24px 0 6px;text-align:left;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden}
.drow{display:flex;justify-content:space-between;gap:16px;padding:11px 16px;font-size:14px}
.drow+.drow{border-top:1px solid #EEF2F7}
.dk{color:#64748B}.dv{font-weight:600;text-align:right}
.id{margin-top:20px;font-family:ui-monospace,Menlo,monospace;background:#F1F5F9;border-radius:8px;padding:9px 14px;color:#334155;display:inline-block;font-size:13px;letter-spacing:.03em}
.certwrap{margin:24px 0 4px}
.cert{display:block;width:100%;border:1px solid #E2E8F0;border-radius:12px;box-shadow:0 4px 14px rgba(15,23,42,.08)}
.foot{color:#94A3B8;font-size:12px;margin-top:26px;text-align:center}
</style></head>
<body>
<div class="bar"><span class="dot">&#9679;</span>Elevity Hub</div>
<div class="wrap"><div class="card">
<div class="ring">${m.icon}</div>
<div class="badge">${m.badge}</div>
<h1 class="title">${m.title}</h1>
<p class="sub">${m.sub}</p>
${certImg}
${details}
<div class="id">${this.esc(certId)}</div>
</div><div class="foot">Elevity Hub &middot; certificate verification</div></div>
</body></html>`;
  }
}
