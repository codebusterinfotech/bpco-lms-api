import { Repository } from 'typeorm';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { VideoSizeService } from './video-size.service';
export type VideoState = 'queued' | 'processing' | 'ready' | 'failed';
export declare function stateFromWebhook(status: number): VideoState | null;
export declare function stateFromVideoObject(status: number): VideoState;
export interface BunnyWebhookBody {
    VideoGuid?: unknown;
    Status?: unknown;
    Timestamp?: unknown;
    Reason?: unknown;
}
export declare class VideoStatusService {
    private readonly tenantDb;
    private readonly stream;
    private readonly videoSize;
    private readonly alerts;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, stream: BunnyStreamService, videoSize: VideoSizeService, alerts: TeamAlertService, tenantRepo: Repository<Tenant>);
    handleWebhook(body: BunnyWebhookBody): Promise<'saved' | 'ignored'>;
    saveFromCheck(lessonId: string, guid: string, s: {
        status: number;
        encodeProgress: number;
        length: number;
    }): Promise<void>;
    checkPending(): Promise<void>;
    checkPendingIn(schema: string, subdomain: string): Promise<void>;
    private fillMissingLengths;
    private ownerOf;
    private apply;
    private afterReady;
}
