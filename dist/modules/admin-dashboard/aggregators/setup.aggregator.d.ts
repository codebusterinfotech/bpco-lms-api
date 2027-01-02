import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { SetupPayload } from '../dashboard.types';
export declare const SETUP_HIDE_STEP = "dashboard_get_started";
export declare class SetupAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(): Promise<SetupPayload>;
    hide(): Promise<void>;
}
