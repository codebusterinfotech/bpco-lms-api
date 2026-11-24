// src/common/rate-limit/rate-limit.ts
//
// Rate limits on sign-in and related endpoints (BP-1.6, DEC-25, GL-8).
import {
  CallHandler,
  ExecutionContext,
  Global,
  HttpException,
  HttpStatus,
  Injectable,
  Module,
  NestInterceptor,
  SetMetadata,
  UseInterceptors,
  applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { getContext } from '../context/async-context';
import { emailHash } from '../crypto/email-crypto';
import { RedisService } from '../services/redis.service';

export type RateLimitGroup = 'signin' | 'reset' | 'invite' | 'refresh' | 'verify' | 'password';

interface GroupLimits {
  /** Failed attempts per IP per window (0 = not counted). Successes don't count (DEC-25, Q1 a). */
  ipFails: number;
  /** Attempts per person (email, or the signed-in user) per window, any result (0 = not counted). */
  perPerson: number;
  /**
   * Count the person per email AND IP (SEC50), so attempts from elsewhere never use up a
   * person's own. Off where the email alone must be capped: reset emails (stops mail bombing).
   */
  perPersonByIp?: boolean;
  /** Requests per IP per window, any result: stops floods. */
  cap: number;
}

/** All numbers are settings (env). RATE_LIMITS_DISABLED is for test environments only and ignored in production. */
export function rateLimitSettings(): { disabled: boolean; windowSec: number; groups: Record<RateLimitGroup, GroupLimits> } {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  const env = process.env;
  const cap = num(env.RATE_LIMIT_IP_CAP, 300);
  return {
    disabled: env.RATE_LIMITS_DISABLED === 'true' && env.NODE_ENV !== 'production',
    windowSec: num(env.RATE_LIMIT_WINDOW_MIN, 15) * 60,
    groups: {
      signin: { ipFails: num(env.RATE_LIMIT_SIGNIN_IP_FAILS, 20), perPerson: num(env.RATE_LIMIT_SIGNIN_PER_EMAIL, 10), perPersonByIp: true, cap },
      reset: { ipFails: num(env.RATE_LIMIT_RESET_IP_FAILS, 20), perPerson: num(env.RATE_LIMIT_RESET_PER_EMAIL, 5), cap },
      invite: { ipFails: num(env.RATE_LIMIT_INVITE_IP_FAILS, 30), perPerson: 0, cap },
      refresh: { ipFails: 0, perPerson: 0, cap: num(env.RATE_LIMIT_REFRESH_IP, 300) },
      verify: { ipFails: 0, perPerson: 0, cap: num(env.RATE_LIMIT_VERIFY_IP, 120) },
      // Current-password checks on signed-in routes (SEC66): per signed-in person, any result.
      password: { ipFails: num(env.RATE_LIMIT_PASSWORD_IP_FAILS, 20), perPerson: num(env.RATE_LIMIT_PASSWORD_PER_USER, 10), cap },
    },
  };
}

const RATE_LIMIT_KEY = 'rateLimitGroup';
const PREFIX = 'rl:';

@Injectable()
export class RateLimitService {
  constructor(private readonly redis: RedisService) {}

  /** Before the handler: flood cap, failed-attempts-per-IP, attempts-per-person. Throws 429. */
  async before(group: RateLimitGroup, req: Request, res: Response): Promise<void> {
    const s = rateLimitSettings();
    if (s.disabled) return;
    const limits = s.groups[group];
    const ip = req.ip || 'unknown';
    await this.hit(`${PREFIX}${group}:cap:${ip}`, limits.cap, s.windowSec, res);
    if (limits.ipFails) await this.check(`${PREFIX}${group}:fail:${ip}`, limits.ipFails, res);
    const who = limits.perPerson ? this.person(req, !!limits.perPersonByIp) : null;
    if (who) await this.hit(`${PREFIX}${group}:who:${who}`, limits.perPerson, s.windowSec, res);
  }

  /** After a failed attempt (4xx, not 429): count it against the IP. */
  async failed(group: RateLimitGroup, req: Request, err: unknown): Promise<void> {
    const s = rateLimitSettings();
    if (s.disabled || !s.groups[group].ipFails) return;
    const status = err instanceof HttpException ? err.getStatus() : 500;
    if (status < 400 || status >= 500 || status === 429) return;
    const key = `${PREFIX}${group}:fail:${req.ip || 'unknown'}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, s.windowSec);
  }

  /**
   * Who the attempt is for: the email in the body (as its HMAC), else the signed-in user.
   * With byIp (sign-in, SEC50) the email counts per IP: counting the email alone let anyone,
   * from anywhere, use up a person's attempts and keep them out. Guessing one email from
   * many addresses is held back by the captcha, which counts per email (CaptchaService).
   */
  private person(req: Request, byIp: boolean): string | null {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    if (typeof email === 'string' && email.trim()) {
      const e = `e:${emailHash(email.trim().toLowerCase())}`;
      return byIp ? `${e}:${req.ip || 'unknown'}` : e;
    }
    const userId = getContext().userId;
    return userId ? `u:${userId}` : null;
  }

  private async hit(key: string, limit: number, windowSec: number, res: Response): Promise<void> {
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, windowSec);
    if (n > limit) await this.tooMany(key, res);
  }

  private async check(key: string, limit: number, res: Response): Promise<void> {
    if (Number((await this.redis.get(key)) ?? 0) >= limit) await this.tooMany(key, res);
  }

  private async tooMany(key: string, res: Response): Promise<never> {
    const ttl = Math.max(1, await this.redis.ttl(key));
    const minutes = Math.ceil(ttl / 60);
    res.setHeader('Retry-After', String(ttl));
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: 'AUTH_RATE_LIMITED',
        message: `Too many attempts, try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
        details: { retryAfterSec: ttl },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

@Injectable()
export class RateLimitInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly limits: RateLimitService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const group = this.reflector.getAllAndOverride<RateLimitGroup | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!group) return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    await this.limits.before(group, req, http.getResponse<Response>());
    return next.handle().pipe(
      catchError((err: unknown) => from(this.limits.failed(group, req, err)).pipe(switchMap(() => throwError(() => err)))),
    );
  }
}

/** Puts an endpoint (or controller) in a rate-limit group (BP-1.6). */
export const RateLimit = (group: RateLimitGroup) =>
  applyDecorators(SetMetadata(RATE_LIMIT_KEY, group), UseInterceptors(RateLimitInterceptor));

@Global()
@Module({
  providers: [RedisService, RateLimitService, RateLimitInterceptor],
  exports: [RateLimitService, RateLimitInterceptor],
})
export class RateLimitModule {}
