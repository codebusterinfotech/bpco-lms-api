import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { WaitingRow } from '../dashboard.types';
export declare const INVITE_WAIT_DAYS = 7;
export declare const DRAFT_STALE_DAYS = 14;
export declare class WaitingAggregator {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    run(subdomain: string): Promise<WaitingRow[]>;
    private iso;
    private learnersOverdue;
    private invitesPending;
    private draftsStale;
    private certificatesExpiring;
    private storage;
}
