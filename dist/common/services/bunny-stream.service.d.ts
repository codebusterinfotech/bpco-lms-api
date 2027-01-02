import { ConfigService } from '@nestjs/config';
export interface TusTicket {
    library_id: string;
    video_id: string;
    signature: string;
    expiration: number;
    endpoint: string;
    collection_id: string | null;
}
export declare class BunnyStreamService {
    private readonly logger;
    private readonly libraryId;
    private readonly apiKey;
    private readonly cdnHostname;
    private readonly tokenKey;
    constructor(config: ConfigService);
    get configured(): boolean;
    createVideo(title: string): Promise<string>;
    deleteVideo(videoId: string): Promise<boolean>;
    deleteVideoResult(videoId: string): Promise<{
        ok: boolean;
        error?: string;
    }>;
    createTusTicket(title: string, ttlSeconds?: number): Promise<TusTicket>;
    getStatus(videoId: string): Promise<{
        status: number;
        encodeProgress: number;
        length: number;
    }>;
    videoSizes(videoId: string): Promise<{
        original: number;
        total: number;
        ready: boolean;
    }>;
    embedUrl(videoId: string): string;
    videoIdFromUrl(url: string): string;
    signedEmbedUrl(videoId: string, ttlSeconds?: number): string;
    hlsUrl(videoId: string): string | null;
}
