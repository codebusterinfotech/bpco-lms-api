export declare class LessonYoutube {
    lessonId: string;
    youtubeVideoId: string;
    youtubeUrl: string;
    cachedTitle: string | null;
    cachedThumbnail: string | null;
    cachedDurationSec: number | null;
    metadataFetchedAt: Date | null;
    minWatchPercent: number | null;
    createdAt: Date;
    updatedAt: Date;
}
