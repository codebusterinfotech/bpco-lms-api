import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export declare const AUDIT_KEEP: {
    readonly changesMonths: 24;
    readonly signInsMonths: 12;
    readonly platformSignInsMonths: 12;
};
export declare class AuditRetentionService {
    private readonly tenantDb;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<{
        changes: number;
        signIns: number;
        platform: number;
    }>;
    cleanWorkspace(schema: string): Promise<{
        changes: number;
        signIns: number;
    }>;
    private deleted;
}
