import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { ActivityEvent } from '../dashboard.types';
export declare class ActivityFeedAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<ActivityEvent[]>;
}
