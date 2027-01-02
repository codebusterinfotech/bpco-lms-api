import { AuditService } from '../../common/services/audit.service';
import { RedisService } from '../../common/services/redis.service';
import { IdentityService } from '../../database/identity/identity.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export interface SsoLoginLink {
    url: string;
    expiresInSec: number;
}
export declare class SsoService {
    private readonly tenantDb;
    private readonly identities;
    private readonly redis;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, identities: IdentityService, redis: RedisService, audit: AuditService);
    loginLink(email: string): Promise<SsoLoginLink>;
    tokenLogin(token: string): Promise<SsoLoginLink>;
    linkForNumber(personNumber: string): Promise<SsoLoginLink>;
    private assertWorkspace;
    private linkFor;
    private activate;
}
