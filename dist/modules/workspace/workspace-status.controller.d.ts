import { WorkspaceLimitsService } from './workspace-limits.service';
import { AccessTokenPayload } from '../auth/auth.constants';
import { IdentityService } from '../../database/identity/identity.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Repository } from 'typeorm';
import { Tenant } from '../../entities/public/tenant.entity';
export declare class WorkspaceStatusController {
    private readonly tenants;
    private readonly limits;
    private readonly tenantDb;
    private readonly identities;
    constructor(tenants: Repository<Tenant>, limits: WorkspaceLimitsService, tenantDb: TenantDataSourceService, identities: IdentityService);
    get(): Promise<{
        status: import("../../common/workspace-status").WorkspaceStatus;
        trialEndsAt: Date | null;
        graceEndsAt: Date | null;
        pausedAt: Date | null;
        pauseReason: string | null;
        deletesAt: Date | null;
        billingUrl: string | null;
        usage: import("./workspace-limits.service").WorkspaceUsage;
        features: Record<string, boolean>;
    }>;
    billingLink(me: AccessTokenPayload): Promise<{
        url: string;
        signedIn: boolean;
    }>;
}
