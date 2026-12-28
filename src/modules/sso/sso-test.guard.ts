// src/modules/sso/sso-test.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Request, Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { ssoBadTestCodeCounter, ssoTestCode, ssoTestPage } from '../../common/sso';
import { countBadTry, refuseOverLimit } from './sso-limit';

/**
 * SW41 (client copy): the test page shows real learners and signs in as them, so every call
 * must carry its access code.
 * - The page off (no key, no switch or no code set): 404.
 * - The code is compared without a timing leak. Wrong ones are counted per address; after
 *   SSO_BAD_KEY_LIMIT of them every call from that address waits for the window to end.
 */
@Injectable()
export class SsoTestPageGuard implements CanActivate {
  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const code = ssoTestCode();
    if (!ssoTestPage() || !code) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const counter = ssoBadTestCodeCounter(req.ip || 'unknown');
    await refuseOverLimit(this.redis, counter, http.getResponse<Response>());

    const sent: unknown = (req.body as { code?: unknown } | undefined)?.code;
    const digest = (v: string) => createHash('sha256').update(v).digest();
    if (typeof sent !== 'string' || !timingSafeEqual(digest(sent.trim()), digest(code))) {
      await countBadTry(this.redis, counter);
      throw new ForbiddenException({ code: 'SSO_TEST_CODE_WRONG', message: 'This access code is not right.' });
    }
    return true;
  }
}
