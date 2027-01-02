export declare class LessonVideo {
    lessonId: string;
    videoProvider: string;
    videoProviderRef: string;
    fileSizeBytes: string;
    durationSeconds: number | null;
    processingStatus: string;
    processingProgressPct: number;
    processingError: string | null;
    qualitiesAvailable: string[] | null;
    thumbnailUrl: string | null;
    minWatchPercent: number;
    bunnyPurgedAt: Date | null;
    sizeConfirmedAt: Date | null;
    bunnyTotalBytes: string | null;
    processingSince: Date | null;
    statusEventAt: Date | null;
    stuckAlertSentAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}
