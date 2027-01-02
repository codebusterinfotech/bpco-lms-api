import { Response } from 'express';
import { RedisService } from '../../common/services/redis.service';
export declare function refuseOverLimit(redis: RedisService, counter: string, res: Response): Promise<void>;
export declare function countBadTry(redis: RedisService, counter: string): Promise<void>;
