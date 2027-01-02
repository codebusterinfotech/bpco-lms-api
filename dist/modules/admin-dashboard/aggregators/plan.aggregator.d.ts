import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { PlanPayload } from '../dashboard.types';
export declare class PlanAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(subdomain: string): Promise<PlanPayload>;
}
