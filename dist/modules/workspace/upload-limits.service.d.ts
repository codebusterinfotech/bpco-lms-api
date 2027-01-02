import { UploadKind } from '../../common/upload-limits';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export interface UploadLimitsDto {
    video_bytes: number;
    audio_bytes: number;
    pdf_bytes: number;
    gallery_image_bytes: number;
    gallery_files_per_upload: number;
    course_image_bytes: number;
    lesson_thumbnail_bytes: number;
    tenant_logo_bytes: number;
    signature_bytes: number;
    lesson_text_bytes: number;
}
export declare class UploadLimitsService {
    private readonly tenantDb;
    private readonly logger;
    private cache;
    constructor(tenantDb: TenantDataSourceService);
    bytes(kind: UploadKind): Promise<number>;
    galleryFiles(): Promise<number>;
    all(): Promise<UploadLimitsDto>;
    forget(): void;
    private read;
    private values;
}
