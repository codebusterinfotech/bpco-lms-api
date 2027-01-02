import { Repository } from 'typeorm';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
export declare class StorageFileCleanupService {
    private readonly tenantDb;
    private readonly storage;
    private readonly alerts;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, storage: BunnyStorageService, alerts: TeamAlertService, tenantRepo: Repository<Tenant>);
    run(): Promise<void>;
    sweepIn(schema: string): Promise<number>;
    deleteDue(): Promise<{
        deleted: number;
        failed: number;
        kept: number;
    }>;
    private handle;
    private stillInUse;
    private dropUnusedPictureRows;
    private tenantIdOf;
    private setRow;
}
