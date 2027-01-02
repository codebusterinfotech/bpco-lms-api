import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { KpisPayload } from '../dashboard.types';
export declare class KpisAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<KpisPayload>;
    private bounds;
    private count;
    private learnersActive;
    private activeCourses;
    private completions;
    private certsIssued;
    private build;
}
