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

/** M6 §6 — public certificate verification page (HTML). Unauthenticated. */
@ApiTags('verify')
@Controller('verify')
@RateLimit('verify')
export class VerifyController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly pdf: CertificatePdfService,
  ) {}

  @Get(':certId')
  @ApiOperation({ summary: 'Public certificate verification page (HTML)' })
  async verify(@Param('certId') certId: string, @Res() res: Response): Promise<void> {
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, max-age=60' });
    const { kind, d } = await this.lookup(certId);
    const status = kind === 'bad' ? 400 : kind === 'missing' ? 404 : 200;
    res.status(status).send(this.page(kind, certId, d));
  }

  /**
   * JSON form of the same lookup, for the in-app (learner SPA) verify page.
   * Public + unauthenticated, identical data to the HTML page.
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

  private esc(s: unknown): string {
    return String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
    );
  }

  /** "3 July 2026" — matches the mockup's long-date style. */
  private fmtDate(d: string | null): string {
    if (!d) return '—';
    const dt = new Date(d);
    return Number.isNaN(dt.getTime())
      ? '—'
      : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  /**
   * Renders the public verify page to the mockup (handover
   * public/01-verify-page.html): warm stone palette, Elevity-orange top bar (never
   * the tenant's brand colour — verification is Elevity's guarantee), a status
   * emblem + badge, a 2-column detail grid, and the certificate image. The invalid
   * / not-found states drop the detail grid and show only a caution message.
   */
  private page(kind: Kind, certId: string, d: CertDetails | null): string {
    // emblem/badge colours + icon + copy per state.
    const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>';
    const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>';
    const XCIRC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>';
    const ALERT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
    const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>';

    const meta: Record<Kind, { fg: string; bg: string; bd: string; icon: string; badge: string; title: string; sub: string }> = {
      valid:    { fg: '#059669', bg: '#ECFDF5', bd: '#A7F3D0', icon: CHECK, badge: 'Active',        title: 'Certificate verified',        sub: 'This certificate has been confirmed as authentic.' },
      expiring: { fg: '#D97706', bg: '#FFFBEB', bd: '#FDE68A', icon: CLOCK, badge: 'Expiring soon', title: 'Certificate verified',        sub: 'This certificate is authentic and currently valid.' },
      expired:  { fg: '#57534E', bg: '#F5F5F4', bd: '#E7E5E4', icon: CLOCK, badge: 'Expired',       title: 'Certificate expired',         sub: 'This certificate is genuine, but its validity period has ended.' },
      revoked:  { fg: '#DC2626', bg: '#FEF2F2', bd: '#FECACA', icon: XCIRC, badge: 'Revoked',       title: 'Certificate revoked',         sub: 'This certificate has been revoked by the issuer and is no longer valid.' },
      missing:  { fg: '#DC2626', bg: '#FEF2F2', bd: '#FECACA', icon: ALERT, badge: 'Invalid',       title: 'This certificate cannot be verified', sub: `The certificate ID ${this.esc(certId)} is not recognised. It may be mistyped or the certificate may have been withdrawn.` },
      bad:      { fg: '#DC2626', bg: '#FEF2F2', bd: '#FECACA', icon: ALERT, badge: 'Invalid',       title: 'This certificate cannot be verified', sub: 'The certificate ID format is not recognised. Please check it and try again.' },
    };
    const m = meta[kind];

    // State note under the header for non-active certs.
    const stateNote =
      kind === 'expiring' ? `Expires on ${this.fmtDate(d?.expires_at ?? null)}`
      : kind === 'expired' ? `Expired on ${this.fmtDate(d?.expires_at ?? null)}`
      : kind === 'revoked' ? `Revoked on ${this.fmtDate(d?.revoked_at ?? null)}`
      : '';

    // Detail grid + certificate image only when we have a real record.
    let body = '';
    if (d) {
      const signedBy = [d.signatory, d.signatory_title].filter(Boolean).map((x) => this.esc(x)).join(', ');
      const items: string[] = [
        `<div class="detail-item full"><div class="d-label">Course</div><div class="d-value">${this.esc(d.course)}</div></div>`,
        `<div class="detail-item full"><div class="d-label">Awarded to</div><div class="d-value">${this.esc(d.learner)}</div></div>`,
        `<div class="detail-item"><div class="d-label">Issued by</div><div class="d-value">${this.esc(d.tenant) || '—'}</div></div>`,
        `<div class="detail-item"><div class="d-label">Status</div><div class="d-value"><span class="status-badge">${kind === 'valid' ? TICK : m.icon}${m.badge}</span></div></div>`,
        `<div class="detail-item"><div class="d-label">Issued on</div><div class="d-value">${this.fmtDate(d.issued_at)}</div></div>`,
        `<div class="detail-item"><div class="d-label">${kind === 'expired' ? 'Expired on' : 'Expires on'}</div><div class="d-value">${d.expires_at ? this.fmtDate(d.expires_at) : 'No expiry'}</div></div>`,
      ];
      if (signedBy) items.push(`<div class="detail-item full"><div class="d-label">Signed by</div><div class="d-value">${signedBy}</div></div>`);

      // The certificate image (never for revoked — no official artefact for an
      // invalidated cert). Relative src resolves behind the /verify/* rewrite and at
      // the raw /api/v1/verify/* path; onerror hides it when no preview exists.
      const certImg =
        kind !== 'revoked'
          ? `<div class="cert-figure"><img src="${this.esc(certId)}/preview.png" alt="Certificate for ${this.esc(d.learner)}" loading="lazy" onerror="this.closest('.cert-figure').style.display='none'"></div>`
          : '';

      body = `
      <div class="cert-id-plate">
        <div class="label">Certificate ID</div>
        <div class="id">${this.esc(certId)}</div>
      </div>
      <div class="detail-grid">${items.join('')}</div>
      ${certImg}
      <div class="verify-footer">
        <p>Certificates on ElevityHub are issued by the training organisation named above and recorded on their private workspace.</p>
        <p>Verification confirms the certificate ID matches a real record. It does not confirm the identity of the holder or the outcome of the course beyond completion.</p>
      </div>`;
    } else {
      body = `
      <div class="cert-id-plate"><div class="label">Certificate ID</div><div class="id">${this.esc(certId)}</div></div>
      <div class="verify-footer"><p>If you believe this is an error, contact the issuing organisation.</p></div>`;
    }

    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verify certificate ${this.esc(certId)} &middot; ElevityHub</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--brand:#EA580C;--fg:${m.fg};--bg:${m.bg};--bd:${m.bd}}
html,body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;color:#1C1917;background:#FAFAF9;min-height:100vh}
.public-shell{min-height:100vh;display:flex;flex-direction:column}
.public-topbar{padding:18px 32px;border-bottom:1px solid #F5F5F4;background:#fff;display:flex;align-items:center;justify-content:space-between}
.brand{display:flex;align-items:center;gap:10px}
.brand .hub{color:#2563EB}
.brand .wordmark{color:#0F172A;font-weight:700;font-size:18px;letter-spacing:-.01em}
.about-link{font-size:13px;font-weight:500;color:#2563EB;text-decoration:none}
.about-link:hover{color:#1E40AF;text-decoration:underline}
.main{flex:1;display:flex;align-items:flex-start;justify-content:center;padding:48px 24px 64px}
.verify-card{background:#fff;border:1px solid #E7E5E4;border-radius:16px;padding:40px 44px;max-width:640px;width:100%;box-shadow:0 4px 16px rgba(28,25,23,.04)}
.verify-header{text-align:center;margin-bottom:32px}
.status-emblem{width:68px;height:68px;border-radius:50%;background:var(--bg);display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px}
.status-emblem svg{width:34px;height:34px;color:var(--fg)}
.verify-title{font-size:24px;font-weight:700;color:#1C1917;letter-spacing:-.02em;margin-bottom:6px}
.verify-subtitle{font-size:15px;color:#57534E;max-width:44ch;margin:0 auto}
.state-note{margin-top:10px;font-size:13px;font-weight:600;color:var(--fg)}
.cert-id-plate{background:#F5F5F4;border-radius:10px;padding:14px 20px;text-align:center;margin-bottom:28px}
.cert-id-plate .label{font-size:11px;color:#78716C;text-transform:uppercase;letter-spacing:.08em;font-weight:600;margin-bottom:4px}
.cert-id-plate .id{font-family:'Roboto Mono',ui-monospace,Menlo,monospace;font-size:17px;color:#1C1917;letter-spacing:.03em;font-weight:600;word-break:break-all}
.detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px 32px;margin-bottom:28px}
.detail-item .d-label{font-size:11px;color:#78716C;text-transform:uppercase;letter-spacing:.06em;font-weight:600;margin-bottom:5px}
.detail-item .d-value{font-size:15px;color:#1C1917;font-weight:500;line-height:1.4}
.detail-item.full{grid-column:1 / -1}
.status-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid var(--bd);background:var(--bg);color:var(--fg)}
.status-badge svg{width:13px;height:13px}
.cert-figure{margin:0 0 28px}
.cert-figure img{display:block;width:100%;border:1px solid #E7E5E4;border-radius:12px;box-shadow:0 4px 14px rgba(28,25,23,.08)}
.verify-footer{text-align:center;padding-top:24px;border-top:1px solid #F5F5F4;font-size:13px;color:#78716C;line-height:1.55}
.verify-footer p+p{margin-top:8px}
.page-foot{padding:20px 32px 32px;text-align:center;font-size:12px;color:#A8A29E}
.page-foot a{color:#78716C;text-decoration:none;margin-left:12px}
.page-foot a:hover{color:#1C1917}
@media (max-width:640px){.verify-card{padding:28px 20px}.detail-grid{grid-template-columns:1fr;gap:18px}.cert-id-plate .id{font-size:15px}}
</style></head>
<body>
<div class="public-shell">
  <div class="public-topbar">
    <div class="brand"><span class="wordmark">Elevity<span class="hub">Hub</span></span></div>
    <a class="about-link" href="https://elevityhub.com/certificate-verification" target="_blank" rel="noopener">About certificate verification</a>
  </div>
  <main class="main">
    <div class="verify-card">
      <div class="verify-header">
        <div class="status-emblem">${m.icon}</div>
        <h1 class="verify-title">${m.title}</h1>
        <p class="verify-subtitle">${m.sub}</p>
        ${stateNote ? `<div class="state-note">${stateNote}</div>` : ''}
      </div>
      ${body}
    </div>
  </main>
  <div class="page-foot">ElevityHub<a href="https://elevityhub.com/privacy" target="_blank" rel="noopener">Privacy</a><a href="https://elevityhub.com/terms" target="_blank" rel="noopener">Terms</a><a href="https://elevityhub.com/contact" target="_blank" rel="noopener">Contact</a></div>
</div>
</body></html>`;
  }
}
