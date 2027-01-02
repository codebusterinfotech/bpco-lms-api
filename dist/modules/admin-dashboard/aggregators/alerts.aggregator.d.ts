import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { DashboardAlert } from '../dashboard.types';
export declare class AlertsAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(subdomain: string): Promise<DashboardAlert[]>;
    private storage;
    private certsExpiring;
    private learnersAtRisk;
}
