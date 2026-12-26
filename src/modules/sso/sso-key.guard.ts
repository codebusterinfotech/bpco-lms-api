// src/modules/sso/sso-key.guard.ts
import { CanActivate, ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { ssoApiKey, ssoBadKeyCounter } from '../../common/sso';
import { countBadTry, refuseOverLimit } from './sso-limit';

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
    await refuseOverLimit(this.redis, counter, http.getResponse<Response>());

    const header = req.headers.authorization ?? '';
    const sent = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const digest = (v: string) => createHash('sha256').update(v).digest();
    if (!sent || !timingSafeEqual(digest(sent), digest(key))) {
      await countBadTry(this.redis, counter);
      throw new UnauthorizedException({ code: 'SSO_KEY_INVALID', message: 'Missing or wrong key.' });
    }
    return true;
  }
}
