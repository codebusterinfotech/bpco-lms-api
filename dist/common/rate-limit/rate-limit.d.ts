import { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { RedisService } from '../services/redis.service';
export type RateLimitGroup = 'signin' | 'reset' | 'invite' | 'refresh' | 'verify' | 'password';
interface GroupLimits {
    ipFails: number;
    perPerson: number;
    perPersonByIp?: boolean;
    cap: number;
}
export declare function rateLimitSettings(): {
    disabled: boolean;
    windowSec: number;
    groups: Record<RateLimitGroup, GroupLimits>;
};
export declare class RateLimitService {
    private readonly redis;
    constructor(redis: RedisService);
    before(group: RateLimitGroup, req: Request, res: Response): Promise<void>;
    failed(group: RateLimitGroup, req: Request, err: unknown): Promise<void>;
    private person;
    private hit;
    private check;
    private tooMany;
}
export declare class RateLimitInterceptor implements NestInterceptor {
    private readonly reflector;
    private readonly limits;
    constructor(reflector: Reflector, limits: RateLimitService);
    intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>>;
}
export declare const RateLimit: (group: RateLimitGroup) => <TFunction extends Function, Y>(target: TFunction | object, propertyKey?: string | symbol, descriptor?: TypedPropertyDescriptor<Y>) => void;
export declare class RateLimitModule {
}
export {};
