// src/modules/health/health.controller.ts
import { Controller, Get, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiTags, ApiOperation, ApiOkResponse } from '@nestjs/swagger';
import { requestContext } from '../../common/context/async-context';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({
    summary: 'Liveness + tenant-resolution probe',
    description:
      'Returns the tenant resolved from the request subdomain by TenantMiddleware. ' +
      'A non-null tenantId proves the multi-tenant request path works. ' +
      'Browsers (Accept: text/html) get a rendered status page; everything ' +
      'else gets JSON, so curl/monitoring probes are unaffected.',
  })
  @ApiOkResponse({
    description: 'Service is up; tenant context (if any) is echoed back.',
  })
  health(@Req() req: Request, @Res() res: Response) {
    const ctx = requestContext.getStore();
    const payload = {
      status: 'ok' as const,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      tenantId: ctx?.tenantId ?? null,
      subdomain: ctx?.subdomain ?? null,
      requestId: ctx?.requestId,
    };

    // Content negotiation: render a status page for browsers, JSON otherwise.
    if (req.accepts(['json', 'html']) === 'html') {
      res.type('html').send(renderHealthPage(payload));
      return;
    }

    res.json(payload);
  }
}

interface HealthPayload {
  status: 'ok';
  uptime: number;
  timestamp: string;
  tenantId: string | null;
  subdomain: string | null;
  requestId?: string;
}

/** Human-readable uptime, e.g. "3h 12m 04s". */
function formatUptime(seconds: number): string {
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor((seconds / 3600) % 24);
  const d = Math.floor(seconds / 86400);
  const pad = (n: number) => String(n).padStart(2, '0');
  const parts = [] as string[];
  if (d) parts.push(`${d}d`);
  if (d || h) parts.push(`${h}h`);
  parts.push(`${pad(m)}m`, `${pad(s)}s`);
  return parts.join(' ');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Self-contained status page — no external assets, safe to serve anywhere. */
function renderHealthPage(p: HealthPayload): string {
  const tenantResolved = Boolean(p.tenantId);
  const tenantLabel = tenantResolved
    ? escapeHtml(p.subdomain ?? 'unknown')
    : 'No tenant context';
  const tenantSub = tenantResolved
    ? `tenant id <code>${escapeHtml(p.tenantId as string)}</code>`
    : 'Central / non-tenant endpoint';

  const rows: Array<[string, string]> = [
    ['Workspace', tenantLabel],
    ['Tenant', tenantSub],
    ['Uptime', formatUptime(p.uptime)],
    ['Checked at', escapeHtml(p.timestamp)],
    ['Request ID', escapeHtml(p.requestId ?? '—')],
  ];

  const rowsHtml = rows
    .map(
      ([k, v]) =>
        `<div class="row"><span class="k">${k}</span><span class="v">${v}</span></div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Elevity Hub · Health</title>
<style>
  :root {
    --bg: #0b1020;
    --card: #141a2e;
    --line: #232b45;
    --text: #e7ecf6;
    --muted: #8a94ad;
    --ok: #2fd27a;
    --accent: #6c8cff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
    font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: var(--text);
    background:
      radial-gradient(900px 500px at 50% -10%, #1b254a 0%, transparent 60%),
      var(--bg);
  }
  .card {
    width: 100%;
    max-width: 440px;
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 28px;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
  }
  .top { display: flex; align-items: center; gap: 12px; margin-bottom: 22px; }
  .logo {
    width: 38px; height: 38px; border-radius: 10px;
    display: grid; place-items: center;
    font-weight: 700; color: #fff;
    background: linear-gradient(135deg, var(--accent), #9d6cff);
  }
  .brand { font-weight: 600; letter-spacing: .2px; }
  .brand small { display: block; color: var(--muted); font-weight: 400; font-size: 12px; }
  .status {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 12px; border-radius: 999px;
    background: rgba(47, 210, 122, .12);
    color: var(--ok); font-weight: 600; font-size: 13px;
    border: 1px solid rgba(47, 210, 122, .35);
    margin-bottom: 20px;
  }
  .dot {
    width: 9px; height: 9px; border-radius: 50%;
    background: var(--ok);
    box-shadow: 0 0 0 0 rgba(47, 210, 122, .6);
    animation: pulse 1.8s infinite;
  }
  @keyframes pulse {
    0% { box-shadow: 0 0 0 0 rgba(47, 210, 122, .55); }
    70% { box-shadow: 0 0 0 10px rgba(47, 210, 122, 0); }
    100% { box-shadow: 0 0 0 0 rgba(47, 210, 122, 0); }
  }
  .row {
    display: flex; justify-content: space-between; gap: 16px;
    padding: 12px 0; border-top: 1px solid var(--line);
  }
  .row .k { color: var(--muted); }
  .row .v { text-align: right; font-weight: 500; word-break: break-word; }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px; color: var(--accent);
    background: rgba(108, 140, 255, .1);
    padding: 2px 6px; border-radius: 6px;
  }
  .foot { margin-top: 20px; color: var(--muted); font-size: 12px; text-align: center; }
</style>
</head>
<body>
  <main class="card">
    <div class="top">
      <div class="logo">E</div>
      <div class="brand">Elevity Hub<small>API health</small></div>
    </div>
    <div class="status"><span class="dot"></span> Service is up</div>
    <div class="rows">${rowsHtml}</div>
    <div class="foot">Liveness &amp; tenant-resolution probe · /api/v1/health</div>
  </main>
</body>
</html>`;
}
