import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export interface PurgeResult {
    id: string;
    purged: boolean;
    files: number;
    videos: number;
    failed: number;
}
export declare class WorkspacePurgeService {
    private readonly tenantDb;
    private readonly storage;
    private readonly stream;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, storage: BunnyStorageService, stream: BunnyStreamService);
    purgeDue(): Promise<PurgeResult[]>;
    private purge;
    private collect;
    private removeFile;
}
