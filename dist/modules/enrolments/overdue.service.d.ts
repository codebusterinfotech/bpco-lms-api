import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
export declare class OverdueService {
    private readonly tenantDb;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, tenantRepo: Repository<Tenant>);
    syncAll(): Promise<void>;
    syncTenant(schema: string): Promise<{
        flagged: number;
        cleared: number;
    }>;
    private rowCount;
}
