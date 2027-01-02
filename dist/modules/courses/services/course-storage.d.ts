import { EntityManager } from 'typeorm';
import type { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
export declare const textBytes: (html: string | null | undefined) => number;
export declare function recomputeCourseStorage(m: EntityManager, courseId: string): Promise<void>;
export declare const WORKSPACE_STORAGE_SQL = "SELECT COALESCE(SUM(storage_bytes), 0)::bigint AS b FROM courses WHERE deleted_at IS NULL";
export declare function assertRoomToRestore(m: EntityManager, limits: WorkspaceLimitsService, bytes: number): Promise<void>;
