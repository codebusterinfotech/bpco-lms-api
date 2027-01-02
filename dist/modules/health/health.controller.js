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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var HealthController_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthController = exports.CHECK_TIMEOUT_MS = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const swagger_1 = require("@nestjs/swagger");
const async_context_1 = require("../../common/context/async-context");
const redis_service_1 = require("../../common/services/redis.service");
const brand_1 = require("../../common/brand");
exports.CHECK_TIMEOUT_MS = 2000;
let HealthController = HealthController_1 = class HealthController {
    ds;
    redis;
    logger = new common_1.Logger(HealthController_1.name);
    constructor(ds, redis) {
        this.ds = ds;
        this.redis = redis;
    }
    async health(req, res) {
        const ctx = async_context_1.requestContext.getStore();
        const [db, redis] = await Promise.all([
            this.check('db', () => this.ds.query('SELECT 1')),
            this.check('redis', () => this.redis.ping()),
        ]);
        const status = db === 'ok' && redis === 'ok' ? 'ok' : 'down';
        const payload = {
            status,
            db,
            redis,
            uptime: process.uptime(),
            timestamp: new Date().toISOString(),
            workspace: Boolean(ctx?.tenantId),
            requestId: ctx?.requestId,
        };
        res.status(status === 'ok' ? 200 : 503);
        if (req.accepts(['json', 'html']) === 'html') {
            res.type('html').send(renderHealthPage(payload));
            return;
        }
        res.json(payload);
    }
    async check(name, run) {
        let timer;
        try {
            await Promise.race([
                run(),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(`timed out after ${exports.CHECK_TIMEOUT_MS} ms`)), exports.CHECK_TIMEOUT_MS);
                }),
            ]);
            return 'ok';
        }
        catch (e) {
            this.logger.warn(`Health check ${name} down: ${e.message}`);
            return 'down';
        }
        finally {
            clearTimeout(timer);
        }
    }
};
exports.HealthController = HealthController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({
        summary: 'Liveness + dependency + tenant-resolution probe',
        description: 'Tests the database (SELECT 1) and Redis (PING), each with a 2 s limit, ' +
            'and says whether the request address resolved to a workspace (TenantMiddleware). ' +
            'workspace: true proves the multi-tenant request path works; the workspace ID is never shown (SEC63). ' +
            'Browsers (Accept: text/html) get a rendered status page; everything ' +
            'else gets JSON, so curl/monitoring probes are unaffected.',
    }),
    (0, swagger_1.ApiOkResponse)({
        description: 'Service, database and Redis are up; workspace says whether the address belongs to a workspace.',
    }),
    (0, swagger_1.ApiServiceUnavailableResponse)({
        description: 'Database or Redis is down (or slower than 2 s); same body with "down" fields.',
    }),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], HealthController.prototype, "health", null);
exports.HealthController = HealthController = HealthController_1 = __decorate([
    (0, swagger_1.ApiTags)('health'),
    (0, common_1.Controller)('health'),
    __param(0, (0, typeorm_1.InjectDataSource)('default')),
    __metadata("design:paramtypes", [typeorm_2.DataSource,
        redis_service_1.RedisService])
], HealthController);
function formatUptime(seconds) {
    const s = Math.floor(seconds % 60);
    const m = Math.floor((seconds / 60) % 60);
    const h = Math.floor((seconds / 3600) % 24);
    const d = Math.floor(seconds / 86400);
    const pad = (n) => String(n).padStart(2, '0');
    const parts = [];
    if (d)
        parts.push(`${d}d`);
    if (d || h)
        parts.push(`${h}h`);
    parts.push(`${pad(m)}m`, `${pad(s)}s`);
    return parts.join(' ');
}
function escapeHtml(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
function renderHealthPage(p) {
    const checkLabel = (state) => state === 'ok' ? '<span class="ok">OK</span>' : '<span class="bad">Down</span>';
    const isUp = p.status === 'ok';
    const rows = [
        ['Database', checkLabel(p.db)],
        ['Redis', checkLabel(p.redis)],
        ['Workspace', p.workspace ? 'Found' : 'None (central address)'],
        ['Uptime', formatUptime(p.uptime)],
        ['Checked at', escapeHtml(p.timestamp)],
        ['Request ID', escapeHtml(p.requestId ?? '—')],
    ];
    const rowsHtml = rows
        .map(([k, v]) => `<div class="row"><span class="k">${k}</span><span class="v">${v}</span></div>`)
        .join('');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${(0, brand_1.displayName)()} · Health</title>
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
      <div class="brand">${(0, brand_1.displayName)()}<small>API health</small></div>
    </div>
    <div class="status${isUp ? '' : ' down'}"><span class="dot"></span> ${isUp ? 'Service is up' : 'Service has a problem'}</div>
    <div class="rows">${rowsHtml}</div>
    <div class="foot">Liveness, database, Redis &amp; tenant-resolution probe · /api/v1/health</div>
  </main>
</body>
</html>`;
}
//# sourceMappingURL=health.controller.js.map