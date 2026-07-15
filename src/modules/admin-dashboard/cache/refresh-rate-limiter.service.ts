// src/modules/admin-dashboard/cache/refresh-rate-limiter.service.ts
import { Injectable } from '@nestjs/common';
import { RedisService } from '../../../common/services/redis.service';

/**
 * Fixed-window rate limiter for POST /admin/dashboard/refresh: 6 requests per
 * 60 seconds, keyed per admin user (backend flows.md §7). Fail-open: if Redis is
 * unreachable, allow the refresh rather than blocking the admin.
 */
@Injectable()
export class RefreshRateLimiterService {
  private readonly WINDOW_SECONDS = 60;
  private readonly MAX_REQUESTS = 6;

  constructor(private readonly redis: RedisService) {}

  /** Returns { allowed, retryAfterSeconds }. */
  async check(adminUserId: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    const key = `dashboard_refresh_rate:${adminUserId}`;
    try {
      const count = await this.redis.incr(key);
      if (count === 1) await this.redis.expire(key, this.WINDOW_SECONDS);
      return { allowed: count <= this.MAX_REQUESTS, retryAfterSeconds: this.WINDOW_SECONDS };
    } catch {
      return { allowed: true, retryAfterSeconds: 0 }; // fail-open
    }
  }
}
