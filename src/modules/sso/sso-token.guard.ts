// src/modules/sso/sso-token.guard.ts
import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { Request, Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { ssoBadTokenCounter, ssoTestPage, ssoTokenEnabled } from '../../common/sso';
import { refuseOverLimit } from './sso-limit';

/**
 * SW26 (client copy): POST /sso/token is called by the learner app with the token the
 * client's app put in the address. Nobody is signed in yet, so the token is the only proof.
 * - This way in off (no SSO_ENC_KEY): 404.
 * - An address that sent SSO_BAD_KEY_LIMIT tokens that cannot be read waits for its window to
 *   end (the count is kept by the controller). A token that is only too old is not counted:
 *   nobody can make one without the key, and people do open an old link.
 */
@Injectable()
export class SsoTokenGuard implements CanActivate {
  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!ssoTokenEnabled()) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
    const http = context.switchToHttp();
    await refuseOverLimit(this.redis, ssoBadTokenCounter(http.getRequest<Request>().ip || 'unknown'), http.getResponse<Response>());
    return true;
  }
}

/** SW26: the test page's routes are there only with its own switch on top of the key (SSO_TEST_PAGE=true). */
@Injectable()
export class SsoTestPageGuard implements CanActivate {
  canActivate(): boolean {
    if (!ssoTestPage()) throw new NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
    return true;
  }
}
