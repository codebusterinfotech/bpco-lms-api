import { EntityManager } from 'typeorm';
import { Course } from '../../entities/tenant/course.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
export interface DripContext {
    course: Course;
    modules: CourseModule[];
    flat: Lesson[];
    byModule: Map<string, Lesson[]>;
    completed: Set<string>;
    enrolledAt: Date;
    timeZone: string;
}
export interface LockState {
    locked: boolean;
    lock_reason: string | null;
    unlock_at: string | null;
    blocking_lesson: {
        id: string;
        title: string;
    } | null;
    prerequisites: Array<{
        id: string;
        title: string;
        content_type: string;
        duration_estimate_minutes: number | null;
        position: number;
        completed: boolean;
    }>;
    prerequisites_progress: {
        completed: number;
        total: number;
    };
}
export declare class DripService {
    buildContext(input: Omit<DripContext, 'byModule'>): DripContext;
    contextFor(m: EntityManager, enrolment: Enrolment, course: Course): Promise<DripContext>;
    resumeLesson(ctx: DripContext, lastOpenedId: string | null): Lesson | null;
    evaluate(ctx: DripContext, lesson: Lesson): LockState;
    private unlockAt;
    private sequentialMode;
    private sequentialBlocker;
    private prerequisites;
}
