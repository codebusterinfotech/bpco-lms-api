import { NameCheck } from '../../common/workspace-names';
import { RedisService } from '../../common/services/redis.service';
import { TenantProvisioningService } from '../../database/provisioning/tenant-provisioning.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { WorkspaceControlService, WorkspaceLimits } from '../workspace/workspace-control.service';
import { WorkspaceLimitsService } from '../workspace/workspace-limits.service';
import { AuditService } from '../../common/services/audit.service';
export interface CreateWorkspaceInput {
    orderId: string;
    name: string;
    displayName: string;
    kind: 'trial' | 'paid';
    admin: {
        email: string;
        name: string;
        passwordHash?: string;
    };
    limits: WorkspaceLimits;
    trialEndsAt?: string;
}
export interface WorkspaceSummary {
    workspaceId: string;
    subdomain: string;
    status: string;
    adminUrl: string;
    ownerIdentityId: string | null;
}
export declare function deletedPurgeDays(): number;
export declare class InternalWorkspacesService {
    private readonly tenantDb;
    private readonly provisioning;
    private readonly control;
    private readonly limits;
    private readonly redis;
    private readonly changes;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService, provisioning: TenantProvisioningService, control: WorkspaceControlService, limits: WorkspaceLimitsService, redis: RedisService, changes: AuditService);
    private logForCustomer;
    checkName(name: string): Promise<NameCheck>;
    create(input: CreateWorkspaceInput, by: string): Promise<WorkspaceSummary & {
        created: boolean;
    }>;
    setStatus(id: string, status: Parameters<WorkspaceControlService['setStatus']>[1], reason: string | undefined, endsAt: string | undefined, by: string): Promise<{
        id: string;
        status: string;
    }>;
    setLimits(id: string, limits: Partial<WorkspaceLimits>, by: string): Promise<{
        id: string;
    } & WorkspaceLimits>;
    remove(id: string, by: string): Promise<{
        id: string;
        status: 'deleted';
        purgeAfter: Date;
    }>;
    usage(id: string): Promise<{
        workspaceId: string;
        status: string;
        users: {
            used: number;
            max: number | null;
        };
        storage: {
            usedBytes: number;
            maxBytes: number | null;
        };
        features: Record<string, boolean>;
    }>;
    loginToken(id: string, email?: string): Promise<{
        url: string;
        expiresInSec: number;
    }>;
    private sameOrder;
    private summary;
    private findByOrder;
    schemaOf(id: string): Promise<string>;
    private findById;
    private liveTenant;
    private notFound;
    private audit;
}
