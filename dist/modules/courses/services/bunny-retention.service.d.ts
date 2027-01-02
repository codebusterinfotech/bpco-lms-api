import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
interface ExpiredVideo {
    lesson_id: string;
    video_provider_ref: string;
    deleted_at: Date;
}
export declare class BunnyRetentionService {
    private readonly tenantDb;
    private readonly stream;
    private readonly storage;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, stream: BunnyStreamService, storage: BunnyStorageService, tenantRepo: Repository<Tenant>);
    purgeExpired(): Promise<{
        scanned: number;
        deleted: number;
        failed: number;
    }>;
    purgeTenant(schema: string, dryRun?: boolean): Promise<{
        scanned: number;
        deleted: number;
        failed: number;
        videos: ExpiredVideo[];
    }>;
    private queueDeletedLessonFiles;
    private purgeDeletedCourseFiles;
    private courseFileKeys;
    private keysInUse;
}
export {};
