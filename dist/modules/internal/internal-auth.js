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
var InternalAuditService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.InternalAuditInterceptor = exports.InternalAuthGuard = exports.InternalAuditService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const rxjs_1 = require("rxjs");
const typeorm_2 = require("typeorm");
const internal_signing_1 = require("../../common/internal-signing");
const redis_service_1 = require("../../common/services/redis.service");
const single_workspace_1 = require("../../common/single-workspace");
const REPLAY_PREFIX = 'internal:req:';
const REPLAY_TTL_SEC = 600;
let InternalAuditService = InternalAuditService_1 = class InternalAuditService {
    ds;
    logger = new common_1.Logger(InternalAuditService_1.name);
    constructor(ds) {
        this.ds = ds;
    }
    async log(entry) {
        try {
            await this.ds.query(`INSERT INTO public.internal_call_logs (direction, key_id, method, path, request_id, ip, result, status, duration_ms)
         VALUES ('from_marketing', $1, $2, $3, $4, $5, $6, $7, $8)`, [entry.keyId, entry.method, entry.path.slice(0, 500), entry.requestId, entry.ip, entry.result, entry.status, entry.durationMs]);
        }
        catch (err) {
            this.logger.warn(`internal call log failed: ${err.message}`);
        }
    }
    async cleanup() {
        const days = Number(process.env.INTERNAL_LOG_RETENTION_DAYS) > 0 ? Number(process.env.INTERNAL_LOG_RETENTION_DAYS) : 90;
        const res = await this.ds.query(`DELETE FROM public.internal_call_logs WHERE created_at < now() - ($1 || ' days')::interval`, [String(days)]);
        return Array.isArray(res) ? Number(res[1] ?? 0) : 0;
    }
};
exports.InternalAuditService = InternalAuditService;
__decorate([
    (0, schedule_1.Cron)('30 3 * * *', { name: 'internal-call-log-cleanup' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], InternalAuditService.prototype, "cleanup", null);
exports.InternalAuditService = InternalAuditService = InternalAuditService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.DataSource])
], InternalAuditService);
let InternalAuthGuard = class InternalAuthGuard {
    redis;
    audit;
    constructor(redis, audit) {
        this.redis = redis;
        this.audit = audit;
    }
    async canActivate(context) {
        if ((0, single_workspace_1.singleWorkspace)())
            throw new common_1.NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
        const req = context.switchToHttp().getRequest();
        const startedAt = Date.now();
        const header = (name) => {
            const v = req.headers[name];
            return (Array.isArray(v) ? v[0] : v) ?? '';
        };
        const keyId = header(internal_signing_1.INTERNAL_HEADERS.keyId);
        const timestamp = header(internal_signing_1.INTERNAL_HEADERS.timestamp);
        const requestId = header(internal_signing_1.INTERNAL_HEADERS.requestId);
        const signature = header(internal_signing_1.INTERNAL_HEADERS.signature);
        const ip = req.ip || 'unknown';
        const refuse = async (reason) => {
            await this.audit.log({
                keyId: keyId || null,
                method: req.method,
                path: req.originalUrl,
                requestId: requestId || null,
                ip,
                result: reason,
                status: 401,
                durationMs: Date.now() - startedAt,
            });
            throw new common_1.UnauthorizedException({ code: 'INTERNAL_AUTH_FAILED', message: 'Not allowed.' });
        };
        const allowed = (process.env.INTERNAL_ALLOWED_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        if (allowed.length && !allowed.includes(ip) && !allowed.includes(ip.replace(/^::ffff:/, '')))
            return refuse('ip_not_allowed');
        if (!keyId || !timestamp || !requestId || !signature)
            return refuse('missing_headers');
        const secret = (0, internal_signing_1.parseKeys)(process.env.INTERNAL_KEYS_FROM_MARKETING).get(keyId);
        if (!secret)
            return refuse('unknown_key');
        const ts = Number(timestamp);
        if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > internal_signing_1.INTERNAL_WINDOW_SEC)
            return refuse('stale_timestamp');
        const expected = (0, internal_signing_1.signCanonical)(secret, (0, internal_signing_1.canonicalRequest)(req.method, req.originalUrl, timestamp, requestId, req.rawBody ?? Buffer.alloc(0)));
        if (!(0, internal_signing_1.signaturesMatch)(signature, expected))
            return refuse('bad_signature');
        if (!(await this.redis.setIfAbsent(`${REPLAY_PREFIX}${requestId}`, REPLAY_TTL_SEC)))
            return refuse('replayed');
        req.internalAuth = { keyId, requestId, startedAt };
        return true;
    }
};
exports.InternalAuthGuard = InternalAuthGuard;
exports.InternalAuthGuard = InternalAuthGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService,
        InternalAuditService])
], InternalAuthGuard);
let InternalAuditInterceptor = class InternalAuditInterceptor {
    audit;
    constructor(audit) {
        this.audit = audit;
    }
    intercept(context, next) {
        const http = context.switchToHttp();
        const req = http.getRequest();
        const res = http.getResponse();
        return next.handle().pipe((0, rxjs_1.finalize)(() => {
            const auth = req.internalAuth;
            void this.audit.log({
                keyId: auth?.keyId ?? null,
                method: req.method,
                path: req.originalUrl,
                requestId: auth?.requestId ?? null,
                ip: req.ip || 'unknown',
                result: 'ok',
                status: res.statusCode,
                durationMs: Date.now() - (auth?.startedAt ?? Date.now()),
            });
        }));
    }
};
exports.InternalAuditInterceptor = InternalAuditInterceptor;
exports.InternalAuditInterceptor = InternalAuditInterceptor = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [InternalAuditService])
], InternalAuditInterceptor);
//# sourceMappingURL=internal-auth.js.map