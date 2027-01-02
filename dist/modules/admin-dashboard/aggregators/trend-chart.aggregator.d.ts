import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { TrendChartPayload } from '../dashboard.types';
export declare class TrendChartAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<TrendChartPayload>;
}
