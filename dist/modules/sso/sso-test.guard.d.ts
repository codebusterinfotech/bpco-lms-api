import { CanActivate, ExecutionContext } from '@nestjs/common';
import { RedisService } from '../../common/services/redis.service';
export declare class SsoTestPageGuard implements CanActivate {
    private readonly redis;
    constructor(redis: RedisService);
    canActivate(context: ExecutionContext): Promise<boolean>;
}
