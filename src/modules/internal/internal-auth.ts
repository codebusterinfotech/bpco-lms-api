// src/modules/internal/internal-auth.ts
//
// Guard + audit for /api/v1/internal/* (BP-2.1, DEC-15): calls from the
// marketing API, signed with HMAC-SHA256, within 5 minutes, never replayed,
// from an allowed IP. Every call is logged, refused ones too.
import {
  CallHandler,
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { Request, Response } from 'express';
import { Observable, finalize } from 'rxjs';
import { DataSource } from 'typeorm';
import {
  INTERNAL_HEADERS,
  INTERNAL_WINDOW_SEC,
  canonicalRequest,
  parseKeys,
  signCanonical,
  signaturesMatch,
} from '../../common/internal-signing';
import { RedisService } from '../../common/services/redis.service';
import { singleWorkspace } from '../../common/single-workspace';

const REPLAY_PREFIX = 'internal:req:';
const REPLAY_TTL_SEC = 600;

type InternalRequest = Request & { rawBody?: Buffer; internalAuth?: { keyId: string; requestId: string; startedAt: number } };

@Injectable()
export class InternalAuditService {
  private readonly logger = new Logger(InternalAuditService.name);
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async log(entry: {
    keyId: string | null;
    method: string;
    path: string;
    requestId: string | null;
    ip: string;
    result: string;
    status: number;
    durationMs: number;
  }): Promise<void> {
    try {
      await this.ds.query(
        `INSERT INTO public.internal_call_logs (direction, key_id, method, path, request_id, ip, result, status, duration_ms)
         VALUES ('from_marketing', $1, $2, $3, $4, $5, $6, $7, $8)`,
        [entry.keyId, entry.method, entry.path.slice(0, 500), entry.requestId, entry.ip, entry.result, entry.status, entry.durationMs],
      );
    } catch (err) {
      this.logger.warn(`internal call log failed: ${(err as Error).message}`);
    }
  }

  /** Keep 90 days (setting INTERNAL_LOG_RETENTION_DAYS). */
  @Cron('30 3 * * *', { name: 'internal-call-log-cleanup' })
  async cleanup(): Promise<number> {
    const days = Number(process.env.INTERNAL_LOG_RETENTION_DAYS) > 0 ? Number(process.env.INTERNAL_LOG_RETENTION_DAYS) : 90;
    const res = await this.ds.query(`DELETE FROM public.internal_call_logs WHERE created_at < now() - ($1 || ' days')::interval`, [String(days)]);
    return Array.isArray(res) ? Number(res[1] ?? 0) : 0;
  }
}

@Injectable()
export class InternalAuthGuard implements CanActivate {
  constructor(
    private readonly redis: RedisService,
    private readonly audit: InternalAuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // SW1: no marketing system controls a single workspace; nothing here is reachable, signed or not.
    if (singleWorkspace()) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
    const req = context.switchToHttp().getRequest<InternalRequest>();
    const startedAt = Date.now();
    const header = (name: string) => {
      const v = req.headers[name];
      return (Array.isArray(v) ? v[0] : v) ?? '';
    };
    const keyId = header(INTERNAL_HEADERS.keyId);
    const timestamp = header(INTERNAL_HEADERS.timestamp);
    const requestId = header(INTERNAL_HEADERS.requestId);
    const signature = header(INTERNAL_HEADERS.signature);
    const ip = req.ip || 'unknown';

    const refuse = async (reason: string): Promise<never> => {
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
      // One answer for every refusal; the reason is only in the log.
      throw new UnauthorizedException({ code: 'INTERNAL_AUTH_FAILED', message: 'Not allowed.' });
    };

    const allowed = (process.env.INTERNAL_ALLOWED_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.length && !allowed.includes(ip) && !allowed.includes(ip.replace(/^::ffff:/, ''))) return refuse('ip_not_allowed');
    if (!keyId || !timestamp || !requestId || !signature) return refuse('missing_headers');

    const secret = parseKeys(process.env.INTERNAL_KEYS_FROM_MARKETING).get(keyId);
    if (!secret) return refuse('unknown_key');

    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > INTERNAL_WINDOW_SEC) return refuse('stale_timestamp');

    const expected = signCanonical(secret, canonicalRequest(req.method, req.originalUrl, timestamp, requestId, req.rawBody ?? Buffer.alloc(0)));
    if (!signaturesMatch(signature, expected)) return refuse('bad_signature');

    // Last: only a correctly signed call may claim its request id.
    if (!(await this.redis.setIfAbsent(`${REPLAY_PREFIX}${requestId}`, REPLAY_TTL_SEC))) return refuse('replayed');

    req.internalAuth = { keyId, requestId, startedAt };
    return true;
  }
}

/** Logs accepted internal calls with their final status and duration. */
@Injectable()
export class InternalAuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: InternalAuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<InternalRequest>();
    const res = http.getResponse<Response>();
    return next.handle().pipe(
      finalize(() => {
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
      }),
    );
  }
}
