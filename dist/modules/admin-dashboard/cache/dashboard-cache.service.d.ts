import { RedisService } from '../../../common/services/redis.service';
import type { DashboardSummary } from '../dashboard.types';
export declare class DashboardCacheService {
    private readonly redis;
    private readonly TTL_SECONDS;
    private readonly logger;
    constructor(redis: RedisService);
    private key;
    get(tenantId: string): Promise<DashboardSummary | null>;
    set(tenantId: string, payload: DashboardSummary): Promise<void>;
    delete(tenantId: string): Promise<void>;
}
