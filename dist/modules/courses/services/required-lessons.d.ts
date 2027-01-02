import { EntityManager } from 'typeorm';
export declare const LAST_REQUIRED_LESSON_MESSAGE = "A published course needs at least one required lesson, or no learner can complete it. Make another lesson required first.";
export declare function wouldLeaveNoRequiredLesson(m: EntityManager, courseId: string, leaving: string[]): Promise<boolean>;
export declare function assertRequiredLessonLeft(m: EntityManager, courseId: string, leaving: string[]): Promise<void>;
