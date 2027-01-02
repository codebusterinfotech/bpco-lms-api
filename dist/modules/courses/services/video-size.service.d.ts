import { Repository } from 'typeorm';
import { TeamAlertService } from '../../../common/services/team-alert.service';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { LessonContentService } from './lesson-content.service';
export declare function realVideoSize(declared: number, bunny: {
    original: number;
    total: number;
    ready: boolean;
}): number | null;
export declare class VideoSizeService {
    private readonly tenantDb;
    private readonly stream;
    private readonly content;
    private readonly uploadLimits;
    private readonly alerts;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, stream: BunnyStreamService, content: LessonContentService, uploadLimits: UploadLimitsService, alerts: TeamAlertService, tenantRepo: Repository<Tenant>);
    confirm(lessonId: string, videoId: string, declared: number, schema?: string): Promise<boolean>;
    fillTotal(lessonId: string, videoId: string, schema?: string): Promise<boolean>;
    private saveTotal;
    private removeOversized;
    confirmPending(): Promise<{
        checked: number;
        confirmed: number;
        totalsSaved: number;
    }>;
    confirmPendingIn(schema: string): Promise<{
        checked: number;
        confirmed: number;
        totalsSaved: number;
    }>;
}
