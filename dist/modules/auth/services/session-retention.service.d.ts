import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
export declare const SESSION_KEEP_DAYS = 90;
export declare class SessionRetentionService {
    private readonly tenantDb;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<{
        removed: number;
    }>;
    cleanWorkspace(schema: string): Promise<number>;
    private deleted;
}
