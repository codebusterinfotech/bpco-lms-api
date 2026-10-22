// src/modules/health/health.controller.ts
import { Controller, Get, Logger, Req, Res } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { requestContext } from '../../common/context/async-context';
import { RedisService } from '../../common/services/redis.service';

/** Each dependency check gives up after this long and counts as down (BP-8.5). */
export const CHECK_TIMEOUT_MS = 2000;

type CheckState = 'ok' | 'down';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    @InjectDataSource('default') private readonly ds: DataSource,
    private readonly redis: RedisService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Liveness + dependency + tenant-resolution probe',
    description:
      'Tests the database (SELECT 1) and Redis (PING), each with a 2 s limit, ' +
      'and returns the tenant resolved from the request subdomain by TenantMiddleware. ' +
      'A non-null tenantId proves the multi-tenant request path works. ' +
      'Browsers (Accept: text/html) get a rendered status page; everything ' +
      'else gets JSON, so curl/monitoring probes are unaffected.',
  })
  @ApiOkResponse({
    description: 'Service, database and Redis are up; tenant context (if any) is echoed back.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Database or Redis is down (or slower than 2 s); same body with "down" fields.',
  })
  async health(@Req() req: Request, @Res() res: Response) {
    const ctx = requestContext.getStore();
    const [db, redis] = await Promise.all([
      this.check('db', () => this.ds.query('SELECT 1')),
      this.check('redis', () => this.redis.ping()),
    ]);
    const status: CheckState = db === 'ok' && redis === 'ok' ? 'ok' : 'down';
    const payload: HealthPayload = {
      status,
      db,
      redis,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      tenantId: ctx?.tenantId ?? null,
      subdomain: ctx?.subdomain ?? null,
      requestId: ctx?.requestId,
    };

    // 503 lets uptime monitors see a problem from the status code alone.
    res.status(status === 'ok' ? 200 : 503);

    // Content negotiation: render a status page for browsers, JSON otherwise.
    if (req.accepts(['json', 'html']) === 'html') {
      res.type('html').send(renderHealthPage(payload));
      return;
    }

    res.json(payload);
  }

  /** Runs one dependency check; error or timeout = down (logged, never returned). */
  private async check(name: string, run: () => Promise<unknown>): Promise<CheckState> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        run(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`timed out after ${CHECK_TIMEOUT_MS} ms`)),
            CHECK_TIMEOUT_MS,
          );
        }),
      ]);
      return 'ok';
    } catch (e) {
      this.logger.warn(`Health check ${name} down: ${(e as Error).message}`);
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}

interface HealthPayload {
  status: CheckState;
  db: CheckState;
  redis: CheckState;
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

  const checkLabel = (state: CheckState) =>
    state === 'ok' ? '<span class="ok">OK</span>' : '<span class="bad">Down</span>';
  const isUp = p.status === 'ok';

  const rows: Array<[string, string]> = [
    ['Database', checkLabel(p.db)],
    ['Redis', checkLabel(p.redis)],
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
    --bad: #ff5c6c;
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
  .status.down {
    background: rgba(255, 92, 108, .12);
    color: var(--bad);
    border-color: rgba(255, 92, 108, .35);
  }
  .status.down .dot { background: var(--bad); animation: none; box-shadow: none; }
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
  .ok { color: var(--ok); }
  .bad { color: var(--bad); }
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
    <div class="status${isUp ? '' : ' down'}"><span class="dot"></span> ${isUp ? 'Service is up' : 'Service has a problem'}</div>
    <div class="rows">${rowsHtml}</div>
    <div class="foot">Liveness, database, Redis &amp; tenant-resolution probe · /api/v1/health</div>
  </main>
</body>
</html>`;
}
