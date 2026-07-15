// src/modules/admin-dashboard/cache/dashboard-cache.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../../common/services/redis.service';
import type { DashboardSummary } from '../dashboard.types';

/**
 * Redis-backed 5-minute cache for the dashboard payload, keyed per tenant
 * (backend api-spec §0.3). Read/write failures never fail the request: a read
 * error is treated as a miss, a write error is logged and swallowed.
 */
@Injectable()
export class DashboardCacheService {
  private readonly TTL_SECONDS = 300; // 5 minutes
  private readonly logger = new Logger('AdminDashboardCache');

  constructor(private readonly redis: RedisService) {}

  private key(tenantId: string): string {
    return `dashboard:tenant:${tenantId}`;
  }

  async get(tenantId: string): Promise<DashboardSummary | null> {
    try {
      const raw = await this.redis.get(this.key(tenantId));
      if (!raw) return null;
      return JSON.parse(raw) as DashboardSummary;
    } catch (e) {
      this.logger.warn(`Cache get failed for tenant ${tenantId}: ${(e as Error).message}`);
      return null; // corrupt cache or Redis down -> treat as miss
    }
  }

  async set(tenantId: string, payload: DashboardSummary): Promise<void> {
    try {
      await this.redis.setEx(this.key(tenantId), JSON.stringify(payload), this.TTL_SECONDS);
    } catch (e) {
      this.logger.warn(`Cache set failed for tenant ${tenantId}: ${(e as Error).message}`);
    }
  }

  async delete(tenantId: string): Promise<void> {
    try {
      await this.redis.del(this.key(tenantId));
    } catch (e) {
      this.logger.warn(`Cache delete failed for tenant ${tenantId}: ${(e as Error).message}`);
    }
  }
}
