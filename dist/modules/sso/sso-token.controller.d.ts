import { Request } from 'express';
import { RedisService } from '../../common/services/redis.service';
import { SsoLoginLink, SsoService } from './sso.service';
declare class SsoTokenDto {
    t: string;
}
export declare class SsoTokenController {
    private readonly sso;
    private readonly redis;
    constructor(sso: SsoService, redis: RedisService);
    token(dto: SsoTokenDto, req: Request): Promise<SsoLoginLink>;
}
export {};
