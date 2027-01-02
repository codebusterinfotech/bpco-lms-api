import { Repository } from 'typeorm';
import { Request, Response } from 'express';
import { RedisService } from '../../../common/services/redis.service';
import { Tenant } from '../../../entities/public/tenant.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { CentralAuthService } from './central-auth.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
export declare class GoogleAuthService {
    private readonly identities;
    private readonly redis;
    private readonly central;
    private readonly tenantRepo;
    private readonly signInEvents;
    private readonly logger;
    constructor(identities: IdentityService, redis: RedisService, central: CentralAuthService, tenantRepo: Repository<Tenant>, signInEvents: SignInEventService);
    initiate(req: Request, res: Response): Promise<void>;
    callback(code: string | undefined, stateParam: string | undefined, req: Request, res: Response): Promise<void>;
    private recordFailed;
    private signInIdentity;
    private exchangeCode;
    private redirectUri;
    private startPage;
}
