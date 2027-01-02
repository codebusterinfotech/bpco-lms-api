import { EntityManager } from 'typeorm';
export type BunnyCleanupReason = 'replaced' | 'abandoned' | 'lesson_deleted' | 'workspace_deleted';
export declare function queueBunnyCleanup(m: EntityManager, items: Array<{
    videoId: string;
    schema: string | null;
    lessonId: string | null;
    reason: BunnyCleanupReason;
}>): Promise<void>;
