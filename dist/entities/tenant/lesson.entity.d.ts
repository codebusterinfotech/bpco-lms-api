export type LessonContentType = 'video' | 'pdf' | 'audio' | 'text' | 'quiz' | 'image_gallery' | 'youtube' | 'external_link';
export declare class Lesson {
    id: string;
    moduleId: string;
    courseId: string;
    contentType: LessonContentType;
    title: string;
    description: string | null;
    sortOrder: number;
    estimatedDurationMinutes: number | null;
    isRequired: boolean;
    completeOnOpen: boolean;
    unlockOffsetDays: number | null;
    unlockDate: string | null;
    storageBytes: string;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
    filesQueuedAt: Date | null;
}
