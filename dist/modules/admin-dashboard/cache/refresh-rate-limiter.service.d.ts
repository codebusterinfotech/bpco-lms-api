import { RedisService } from '../../../common/services/redis.service';
export declare class RefreshRateLimiterService {
    private readonly redis;
    private readonly WINDOW_SECONDS;
    private readonly MAX_REQUESTS;
    constructor(redis: RedisService);
    check(adminUserId: string): Promise<{
        allowed: boolean;
        retryAfterSeconds: number;
    }>;
}
