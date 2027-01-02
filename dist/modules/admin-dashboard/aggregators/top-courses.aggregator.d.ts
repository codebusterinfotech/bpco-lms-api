import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { TopCourse } from '../dashboard.types';
export declare class TopCoursesAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<TopCourse[]>;
}
