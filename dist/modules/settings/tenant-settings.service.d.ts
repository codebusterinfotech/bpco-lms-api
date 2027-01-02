import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { UploadLimitsService } from '../workspace/upload-limits.service';
import { AuditService } from '../../common/services/audit.service';
import { QuizSettings } from '../courses/quiz-settings';
export interface SettingsDto {
    allow_lesson_delete_with_progress: boolean;
    logo_url: string | null;
    bunny_video_delete_after_days: number;
    require_admin_2fa: boolean;
    quiz_defaults: QuizSettings;
    time_zone: string;
}
export declare class TenantSettingsService {
    private readonly tenantDb;
    private readonly storage;
    private readonly uploadLimits;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, storage: BunnyStorageService, uploadLimits: UploadLimitsService, audit: AuditService);
    get(): Promise<SettingsDto>;
    patch(body: Record<string, unknown>, actorId: string): Promise<SettingsDto>;
    fillBrowserTimeZone(zone: unknown, actorId: string): Promise<{
        time_zone: string;
        filled: boolean;
    }>;
    private logChanges;
    uploadLogo(file: {
        buffer: Buffer;
        mimetype: string;
        size: number;
    } | undefined, actorId: string): Promise<{
        logo_url: string;
        uploaded_at: string;
    }>;
    removeLogo(actorId: string): Promise<void>;
    logoImage(): Promise<Buffer>;
    currentLogoKey(): Promise<string | null>;
    private logoKey;
    private dto;
    private write;
    private readKey;
}
