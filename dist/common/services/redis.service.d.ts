import { OnModuleDestroy } from '@nestjs/common';
export declare class RedisService implements OnModuleDestroy {
    private readonly client;
    constructor();
    setEx(key: string, value: string, ttlSec: number): Promise<void>;
    get(key: string): Promise<string | null>;
    del(key: string): Promise<void>;
    incr(key: string): Promise<number>;
    takeTry(key: string, windowSec: number): Promise<number>;
    giveBackTry(key: string): Promise<void>;
    setIfAbsent(key: string, ttlSec: number): Promise<boolean>;
    ttl(key: string): Promise<number>;
    expire(key: string, ttlSec: number): Promise<void>;
    ping(): Promise<string>;
    getDel(key: string): Promise<string | null>;
    onModuleDestroy(): Promise<void>;
}
