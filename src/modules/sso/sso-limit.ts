// src/modules/sso/sso-limit.ts
//
// One address that keeps sending wrong keys (SW17) or tokens that cannot be read (SW26) is
// stopped until its window ends. Both ways in share the limit and the window; each has its
// own counter.
import { HttpException, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { SSO_BAD_KEY_LIMIT, SSO_BAD_KEY_WINDOW_SEC } from '../../common/sso';

/** 429 with "Retry-After" when this counter is at the limit. */
export async function refuseOverLimit(redis: RedisService, counter: string, res: Response): Promise<void> {
  if (Number((await redis.get(counter)) ?? 0) < SSO_BAD_KEY_LIMIT) return;
  const ttl = Math.max(1, await redis.ttl(counter));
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

/** One more bad try; the window starts with the first. */
export async function countBadTry(redis: RedisService, counter: string): Promise<void> {
  if ((await redis.incr(counter)) === 1) await redis.expire(counter, SSO_BAD_KEY_WINDOW_SEC);
}
