import { DataSource } from 'typeorm';
import { Request, Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
export declare const CHECK_TIMEOUT_MS = 2000;
export declare class HealthController {
    private readonly ds;
    private readonly redis;
    private readonly logger;
    constructor(ds: DataSource, redis: RedisService);
    health(req: Request, res: Response): Promise<void>;
    private check;
}
