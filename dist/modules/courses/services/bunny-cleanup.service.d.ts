import { Repository } from 'typeorm';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
export declare function retryDelayMinutes(attempts: number): number;
export declare class BunnyCleanupService {
    private readonly tenantDb;
    private readonly stream;
    private readonly alerts;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, stream: BunnyStreamService, alerts: TeamAlertService, tenantRepo: Repository<Tenant>);
    run(): Promise<void>;
    sweepIn(schema: string): Promise<number>;
    deleteDue(): Promise<{
        deleted: number;
        failed: number;
        kept: number;
    }>;
    private handle;
    private stillInUse;
    private schemaExists;
    private setRow;
}
