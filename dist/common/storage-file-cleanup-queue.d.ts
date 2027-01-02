import { EntityManager } from 'typeorm';
export type FileCleanupReason = 'replaced' | 'removed' | 'unused_picture' | 'lesson_deleted';
export declare function queueFileCleanup(m: EntityManager, items: Array<{
    stored: string | null | undefined;
    lessonId: string | null;
    reason: FileCleanupReason;
    afterDays: number;
}>): Promise<number>;
