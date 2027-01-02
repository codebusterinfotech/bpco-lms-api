import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { LessonContentService } from '../services/lesson-content.service';
import { VideoStatusService } from '../services/video-status.service';
import { PutExternalLinkDto, PutYoutubeDto, UpdateTextDto, UpdateAudioSettingsDto, UpdateGalleryDto, UpdateGalleryImageDto, UpdatePdfSettingsDto, UpdateVideoSettingsDto, FinalizeVideoDto, VideoTusTicketDto } from '../dto/lesson-content.dto';
interface UploadedMulterFile {
    buffer: Buffer;
    originalname: string;
    size: number;
    mimetype: string;
}
export declare class LessonContentController {
    private readonly svc;
    private readonly bunny;
    private readonly stream;
    private readonly limits;
    private readonly videoStatus;
    private readonly uploadLimits;
    private readonly logger;
    constructor(svc: LessonContentService, bunny: BunnyStorageService, stream: BunnyStreamService, limits: WorkspaceLimitsService, videoStatus: VideoStatusService, uploadLimits: UploadLimitsService);
    private assertVideoFits;
    private afterStore;
    private storeUpload;
    getText(id: string): Promise<{
        content_html: string;
        lesson_id: string;
        created_at: string;
        updated_at: string;
    }>;
    uploadTextImage(id: string, file?: UploadedMulterFile): Promise<{
        url: string;
    }>;
    updateText(id: string, dto: UpdateTextDto): Promise<{
        content_html: string;
        lesson_id: string;
        created_at: string;
        updated_at: string;
    }>;
    getYoutube(id: string): Promise<{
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
    putYoutube(id: string, dto: PutYoutubeDto): Promise<{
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
    getExternalLink(id: string): Promise<{
        lesson_id: string;
        external_url: string;
        button_label: string;
        short_description: string | null;
        created_at: string;
        updated_at: string;
    } | null>;
    putExternalLink(id: string, dto: PutExternalLinkDto): Promise<{
        lesson_id: string;
        external_url: string;
        button_label: string;
        short_description: string | null;
        created_at: string;
        updated_at: string;
    }>;
    getVideo(id: string): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    } | null>;
    private signBunnyVideo;
    uploadVideo(id: string, file?: UploadedMulterFile): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    }>;
    updateVideo(id: string, dto: UpdateVideoSettingsDto): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    }>;
    videoTusTicket(id: string, dto: VideoTusTicketDto): Promise<import("../../../common/services/bunny-stream.service").TusTicket>;
    finalizeVideo(id: string, dto: FinalizeVideoDto): Promise<{
        lesson_id: string;
        video_provider: string;
        video_url: string;
        file_size_bytes: number;
        duration_seconds: number | null;
        processing_status: string;
        min_watch_percent: number;
        size_confirmed: boolean;
    }>;
    videoEncodeStatus(id: string): Promise<{
        encoding: boolean;
        progress: number;
        state: "check_failed";
    } | {
        encoding: boolean;
        progress: number;
        state: "queued" | "processing" | "ready" | "error";
    }>;
    getAudio(id: string): Promise<{
        lesson_id: string;
        audio_url: string | null;
        file_name: string;
        file_size_bytes: number;
        file_format: string;
        duration_seconds: number | null;
        min_listen_percent: number;
        thumbnail_url: string | null;
    } | null>;
    uploadAudio(id: string, file?: UploadedMulterFile): Promise<{
        lesson_id: string;
        audio_url: string | null;
        file_name: string;
        file_size_bytes: number;
        file_format: string;
        duration_seconds: number | null;
        min_listen_percent: number;
        thumbnail_url: string | null;
    }>;
    updateAudio(id: string, dto: UpdateAudioSettingsDto): Promise<{
        lesson_id: string;
        audio_url: string | null;
        file_name: string;
        file_size_bytes: number;
        file_format: string;
        duration_seconds: number | null;
        min_listen_percent: number;
        thumbnail_url: string | null;
    }>;
    getPdf(id: string): Promise<{
        lesson_id: string;
        pdf_url: string | null;
        file_name: string;
        file_size_bytes: number;
        page_count: number | null;
        auto_complete_on_last_page: boolean;
        min_pages_read: number | null;
    } | null>;
    uploadPdf(id: string, file?: UploadedMulterFile): Promise<{
        lesson_id: string;
        pdf_url: string | null;
        file_name: string;
        file_size_bytes: number;
        page_count: number | null;
        auto_complete_on_last_page: boolean;
        min_pages_read: number | null;
    }>;
    updatePdf(id: string, dto: UpdatePdfSettingsDto): Promise<{
        lesson_id: string;
        pdf_url: string | null;
        file_name: string;
        file_size_bytes: number;
        page_count: number | null;
        auto_complete_on_last_page: boolean;
        min_pages_read: number | null;
    }>;
    getGallery(id: string): Promise<{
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
    uploadGallery(id: string, files?: UploadedMulterFile[]): Promise<{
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
    updateGallery(id: string, dto: UpdateGalleryDto): Promise<{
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
    updateGalleryImage(id: string, imageId: string, dto: UpdateGalleryImageDto): Promise<{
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
    removeGalleryImage(id: string, imageId: string): Promise<{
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
}
export {};
