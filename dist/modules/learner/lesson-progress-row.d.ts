import { EntityManager } from 'typeorm';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
export declare function lessonProgressRow(m: EntityManager, keys: {
    enrolmentId: string;
    lessonId: string;
    userId: string;
    courseId: string;
}): Promise<LessonProgress>;
