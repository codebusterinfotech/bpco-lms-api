import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export declare class ReportExportCleanupService {
    private readonly tenantDb;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<{
        deleted: number;
        failed: number;
    }>;
    cleanTenant(schema: string): Promise<{
        deleted: number;
        failed: number;
    }>;
}
