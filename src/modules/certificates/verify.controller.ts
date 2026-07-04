// src/modules/certificates/verify.controller.ts
import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

const CERT_RE = /^CERT-[A-Z0-9]{3,6}-[0-9]{4}-[0-9]{6}$/;

/** M6 §6 — public certificate verification stub. Unauthenticated. */
@ApiTags('verify')
@Controller('verify')
export class VerifyController {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  @Get(':certId')
  @ApiOperation({ summary: 'Public certificate verification page (HTML)' })
  async verify(@Param('certId') certId: string, @Res() res: Response): Promise<void> {
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, max-age=60' });
    if (!CERT_RE.test(certId)) { res.status(400).send(this.page('The certificate ID format is not recognised.', certId, 'bad')); return; }

    const row = (await this.ds.query(
      `SELECT status, expires_at FROM public.certificate_verification_index WHERE certificate_id_text = $1`,
      [certId],
    ))[0];
    if (!row) { res.status(404).send(this.page('No certificate with this ID was found.', certId, 'missing')); return; }

    const expired = row.status === 'active' && row.expires_at && new Date(row.expires_at).getTime() < Date.now();
    if (row.status === 'active' && !expired) {
      res.status(200).send(this.page('This certificate ID exists and is currently valid.', certId, 'valid', 'Full verification details are coming soon.'));
    } else {
      res.status(200).send(this.page('This certificate is not currently valid.', certId, 'invalid'));
    }
  }

  private page(message: string, certId: string, kind: string, sub = ''): string {
    const color = kind === 'valid' ? '#047857' : kind === 'invalid' ? '#B45309' : '#B91C1C';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Certificate verification · Elevity Hub</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#F8FAFC;color:#0F172A;margin:0}
.bar{background:#0F172A;color:#fff;padding:14px 24px;font-weight:700}
.wrap{max-width:560px;margin:64px auto;padding:0 20px;text-align:center}
.card{background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:40px 32px;box-shadow:0 4px 12px rgba(15,23,42,.04)}
.badge{display:inline-block;padding:6px 14px;border-radius:999px;background:${color}1a;color:${color};font-weight:700;font-size:13px;margin-bottom:16px}
.msg{font-size:18px;font-weight:600;margin:0 0 8px}.sub{color:#64748B;font-size:14px}
.id{margin-top:18px;font-family:monospace;background:#F1F5F9;border-radius:8px;padding:8px 12px;color:#334155;display:inline-block}
.foot{color:#94A3B8;font-size:12px;margin-top:28px}</style></head>
<body><div class="bar">● Elevity Hub</div><div class="wrap"><div class="card">
<div class="badge">${kind === 'valid' ? 'VALID' : kind === 'invalid' ? 'NOT VALID' : 'NOT FOUND'}</div>
<p class="msg">${message}</p>${sub ? `<p class="sub">${sub}</p>` : ''}
<div class="id">${certId}</div></div><div class="foot">Elevity Hub certificate verification</div></div></body></html>`;
  }
}
