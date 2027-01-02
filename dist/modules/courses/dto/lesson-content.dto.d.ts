export declare class UpdateTextDto {
    content_html?: string;
}
export declare class PutYoutubeDto {
    youtube_url: string;
    min_watch_percent?: number | null;
    duration_seconds?: number;
}
export declare class PutExternalLinkDto {
    external_url: string;
    button_label?: string;
    short_description?: string | null;
}
export declare class UpdateVideoSettingsDto {
    min_watch_percent: number;
}
export declare class UpdateAudioSettingsDto {
    min_listen_percent?: number;
    thumbnail_url?: string | null;
}
export declare class UpdatePdfSettingsDto {
    auto_complete_on_last_page: boolean;
    min_pages_read?: number | null;
}
export declare class UpdateGalleryDto {
    order?: string[];
    min_images_viewed?: number | null;
}
export declare class UpdateGalleryImageDto {
    caption: string | null;
}
export declare class VideoTusTicketDto {
    size_bytes?: number;
    content_type?: string;
}
export declare class FinalizeVideoDto {
    video_id: string;
    size_bytes?: number;
}
