// src/modules/sso/sso-key.guard.ts
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { SSO_BAD_KEY_LIMIT, SSO_BAD_KEY_WINDOW_SEC, ssoApiKey, ssoBadKeyCounter } from '../../common/sso';

/**
 * SW17 (client copy): the key of the client's app, checked before anything else of the call
 * (a guard runs before the body is read into the DTO).
 * - SSO off (no key set): 404, like the other parts this copy switches by a setting.
 * - The key is compared without a timing leak. Wrong keys are counted per address; after
 *   SSO_BAD_KEY_LIMIT of them every call from that address waits for the window to end.
 *   Refusals about a person (not found, switched off) are not counted: the client's app may
 *   ask for many people the admin has not added.
 */
@Injectable()
export class SsoKeyGuard implements CanActivate {
  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = ssoApiKey();
    if (!key) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const counter = ssoBadKeyCounter(req.ip || 'unknown');
    if (Number((await this.redis.get(counter)) ?? 0) >= SSO_BAD_KEY_LIMIT) {
      const ttl = Math.max(1, await this.redis.ttl(counter));
      const minutes = Math.ceil(ttl / 60);
      http.getResponse<Response>().setHeader('Retry-After', String(ttl));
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

    const header = req.headers.authorization ?? '';
    const sent = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const digest = (v: string) => createHash('sha256').update(v).digest();
    if (!sent || !timingSafeEqual(digest(sent), digest(key))) {
      if ((await this.redis.incr(counter)) === 1) await this.redis.expire(counter, SSO_BAD_KEY_WINDOW_SEC);
      throw new UnauthorizedException({ code: 'SSO_KEY_INVALID', message: 'Missing or wrong key.' });
    }
    return true;
  }
}
