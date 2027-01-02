import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { TipTapSanitizerService } from '../../../common/services/tiptap-sanitizer.service';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { PutExternalLinkDto, PutYoutubeDto, UpdateTextDto } from '../dto/lesson-content.dto';
export declare class LessonContentService {
    private readonly tenantDb;
    private readonly audit;
    private readonly sanitizer;
    private readonly uploadLimits;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService, sanitizer: TipTapSanitizerService, uploadLimits: UploadLimitsService);
    getText(lessonId: string): Promise<{
        content_html: string;
        lesson_id: string;
        created_at: string;
        updated_at: string;
    }>;
    private textImages;
    private markTextImageUse;
    private queueReplaced;
    addTextImage(lessonId: string, file: {
        url: string;
        sizeBytes: number;
    }): Promise<{
        url: string;
    }>;
    updateText(lessonId: string, dto: UpdateTextDto): Promise<{
        content_html: string;
        lesson_id: string;
        created_at: string;
        updated_at: string;
    }>;
    getYoutube(lessonId: string): Promise<{
        lesson_id: string;
        youtube_video_id: string;
        youtube_url: string;
        cached_title: string | null;
        cached_thumbnail: string | null;
        cached_duration_sec: number | null;
        metadata_fetched_at: string | null;
        min_watch_percent: number | null;
        embed_url: string;
        created_at: string;
        updated_at: string;
    } | null>;
    putYoutube(lessonId: string, dto: PutYoutubeDto): Promise<{
        lesson_id: string;
        youtube_video_id: string;
        youtube_url: string;
        cached_title: string | null;
        cached_thumbnail: string | null;
        cached_duration_sec: number | null;
        metadata_fetched_at: string | null;
        min_watch_percent: number | null;
        embed_url: string;
        created_at: string;
        updated_at: string;
    }>;
    getExternalLink(lessonId: string): Promise<{
        lesson_id: string;
        external_url: string;
        button_label: string;
        short_description: string | null;
        created_at: string;
        updated_at: string;
    } | null>;
    putExternalLink(lessonId: string, dto: PutExternalLinkDto): Promise<{
        lesson_id: string;
        external_url: string;
        button_label: string;
        short_description: string | null;
        created_at: string;
        updated_at: string;
    }>;
    getVideo(lessonId: string): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    } | null>;
    assertVideoUploadable(lessonId: string): Promise<void>;
    recordVideoTicket(lessonId: string, videoId: string): Promise<void>;
    private useVideoTicket;
    setVideoLength(lessonId: string, seconds: number): Promise<void>;
    setVideo(lessonId: string, file: {
        url: string;
        sizeBytes: number;
        provider?: string;
        stream?: {
            videoId: unknown;
        };
    }): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    }>;
    confirmVideoSize(lessonId: string, bytes: number, schema?: string): Promise<void>;
    updateVideo(lessonId: string, minWatchPercent: number): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    }>;
    getAudio(lessonId: string): Promise<{
        lesson_id: string;
        audio_url: string | null;
        file_name: string;
        file_size_bytes: number;
        file_format: string;
        duration_seconds: number | null;
        min_listen_percent: number;
        thumbnail_url: string | null;
    } | null>;
    setAudio(lessonId: string, file: {
        url: string;
        fileName: string;
        sizeBytes: number;
        format: string;
        durationSeconds: number | null;
    }): Promise<{
        lesson_id: string;
        audio_url: string | null;
        file_name: string;
        file_size_bytes: number;
        file_format: string;
        duration_seconds: number | null;
        min_listen_percent: number;
        thumbnail_url: string | null;
    }>;
    updateAudio(lessonId: string, dto: {
        minListenPercent?: number;
        thumbnailUrl?: string | null;
    }): Promise<{
        lesson_id: string;
        audio_url: string | null;
        file_name: string;
        file_size_bytes: number;
        file_format: string;
        duration_seconds: number | null;
        min_listen_percent: number;
        thumbnail_url: string | null;
    }>;
    getPdf(lessonId: string): Promise<{
        lesson_id: string;
        pdf_url: string | null;
        file_name: string;
        file_size_bytes: number;
        page_count: number | null;
        auto_complete_on_last_page: boolean;
        min_pages_read: number | null;
    } | null>;
    setPdf(lessonId: string, file: {
        url: string;
        fileName: string;
        sizeBytes: number;
        pageCount: number | null;
    }): Promise<{
        lesson_id: string;
        pdf_url: string | null;
        file_name: string;
        file_size_bytes: number;
        page_count: number | null;
        auto_complete_on_last_page: boolean;
        min_pages_read: number | null;
    }>;
    updatePdf(lessonId: string, autoCompleteOnLastPage: boolean, minPagesRead?: number | null): Promise<{
        lesson_id: string;
        pdf_url: string | null;
        file_name: string;
        file_size_bytes: number;
        page_count: number | null;
        auto_complete_on_last_page: boolean;
        min_pages_read: number | null;
    }>;
    private readonly MAX_GALLERY_IMAGES;
    getGallery(lessonId: string): Promise<{
        lesson_id: string;
        image_count: number;
        max_images: number;
        min_images_viewed: number | null;
        images: {
            id: string;
            image_url: string | null;
            file_name: string;
            file_size_bytes: number;
            caption: string | null;
            sort_order: number;
            width: number | null;
            height: number | null;
        }[];
    }>;
    addGalleryImages(lessonId: string, files: Array<{
        url: string;
        fileName: string;
        sizeBytes: number;
    }>): Promise<{
        lesson_id: string;
        image_count: number;
        max_images: number;
        min_images_viewed: number | null;
        images: {
            id: string;
            image_url: string | null;
            file_name: string;
            file_size_bytes: number;
            caption: string | null;
            sort_order: number;
            width: number | null;
            height: number | null;
        }[];
    }>;
    removeGalleryImage(lessonId: string, imageId: string): Promise<{
        lesson_id: string;
        image_count: number;
        max_images: number;
        min_images_viewed: number | null;
        images: {
            id: string;
            image_url: string | null;
            file_name: string;
            file_size_bytes: number;
            caption: string | null;
            sort_order: number;
            width: number | null;
            height: number | null;
        }[];
    }>;
    updateGalleryImage(lessonId: string, imageId: string, caption: string | null): Promise<{
        lesson_id: string;
        image_count: number;
        max_images: number;
        min_images_viewed: number | null;
        images: {
            id: string;
            image_url: string | null;
            file_name: string;
            file_size_bytes: number;
            caption: string | null;
            sort_order: number;
            width: number | null;
            height: number | null;
        }[];
    }>;
    reorderGallery(lessonId: string, orderedIds: string[]): Promise<{
        lesson_id: string;
        image_count: number;
        max_images: number;
        min_images_viewed: number | null;
        images: {
            id: string;
            image_url: string | null;
            file_name: string;
            file_size_bytes: number;
            caption: string | null;
            sort_order: number;
            width: number | null;
            height: number | null;
        }[];
    }>;
    setGalleryMinImages(lessonId: string, minImagesViewed?: number | null): Promise<{
        lesson_id: string;
        image_count: number;
        max_images: number;
        min_images_viewed: number | null;
        images: {
            id: string;
            image_url: string | null;
            file_name: string;
            file_size_bytes: number;
            caption: string | null;
            sort_order: number;
            width: number | null;
            height: number | null;
        }[];
    }>;
    private logLesson;
    private syncGalleryCount;
    private recomputeStorage;
    private recomputeGalleryStorage;
    private galleryDto;
    private assertSafeUrl;
    private lessonOfType;
    private contentNotFound;
}
