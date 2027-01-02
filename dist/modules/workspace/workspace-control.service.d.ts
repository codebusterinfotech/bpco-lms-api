import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AuditService } from '../../common/services/audit.service';
export type SettableStatus = 'trial' | 'active' | 'grace' | 'paused' | 'suspended';
export declare const SETTABLE_STATUSES: SettableStatus[];
export interface WorkspaceLimits {
    maxUsers: number | null;
    storageGb: number | null;
    features: Record<string, boolean>;
}
export type ControlActor = string;
export declare class WorkspaceControlService {
    private readonly tenantDb;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService);
    private logForCustomer;
    setStatus(tenantId: string, status: SettableStatus, opts: {
        reason?: string;
        endsAt?: string;
        by: ControlActor;
    }): Promise<{
        id: string;
        status: string;
    }>;
    setLimits(tenantId: string, dto: {
        maxUsers?: number | null;
        storageGb?: number | null;
        features?: Record<string, boolean>;
    }, by: ControlActor): Promise<{
        id: string;
    } & WorkspaceLimits>;
}
