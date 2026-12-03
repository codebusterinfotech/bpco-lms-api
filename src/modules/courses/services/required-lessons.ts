// src/modules/courses/services/required-lessons.ts
import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Course } from '../../../entities/tenant/course.entity';

/** OP176: what the admin is told when a change would leave a published course with no required lesson. */
export const LAST_REQUIRED_LESSON_MESSAGE =
  'A published course needs at least one required lesson, or no learner can complete it. Make another lesson required first.';

/**
 * OP176 (DEC-218 Q11): completion needs at least one required lesson (enrolment rollup), so on a
 * published course the last required lesson cannot be switched to Optional or deleted, alone or with
 * its module. `leaving` are the lessons about to stop counting. True when that change would leave
 * the published course with no required lesson. A draft course is never blocked: its publish check
 * has the same rule. False when none of the leaving lessons is required.
 */
export async function wouldLeaveNoRequiredLesson(m: EntityManager, courseId: string, leaving: string[]): Promise<boolean> {
  if (leaving.length === 0) return false;
  const course = await m.getRepository(Course).findOne({ where: { id: courseId }, select: { id: true, status: true } });
  if (course?.status !== 'published') return false;
  const [{ leavingRequired, left }] = await m.query(
    `SELECT COUNT(*) FILTER (WHERE id = ANY($2::uuid[]))::int AS "leavingRequired",
            COUNT(*) FILTER (WHERE NOT (id = ANY($2::uuid[])))::int AS "left"
       FROM lessons WHERE course_id = $1 AND is_required = true AND deleted_at IS NULL`,
    [courseId, leaving],
  );
  return leavingRequired > 0 && left === 0;
}

/** OP176: refuses (409 last_required_lesson) a change that would leave a published course with no required lesson. */
export async function assertRequiredLessonLeft(m: EntityManager, courseId: string, leaving: string[]): Promise<void> {
  if (await wouldLeaveNoRequiredLesson(m, courseId, leaving))
    throw new ConflictException({ error: { code: 'last_required_lesson', message: LAST_REQUIRED_LESSON_MESSAGE } });
}
