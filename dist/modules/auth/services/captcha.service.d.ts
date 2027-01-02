import { RedisService } from '../../../common/services/redis.service';
export declare class CaptchaService {
    private readonly redis;
    private readonly logger;
    constructor(redis: RedisService);
    get enabled(): boolean;
    get siteKey(): string | null;
    private get minScore();
    private keys;
    failureCount(email: string, ip: string): Promise<number>;
    isRequired(email: string, ip: string): Promise<boolean>;
    recordFailure(email: string, ip: string): Promise<void>;
    clearFailures(email: string, ip: string): Promise<void>;
    assertPassed(email: string, ip: string, token?: string): Promise<void>;
    private verifyToken;
}
