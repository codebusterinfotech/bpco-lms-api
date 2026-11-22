// src/modules/courses/services/course-enrolments.ts
import { EntityManager } from 'typeorm';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';

/**
 * Re-rolls every enrolment on a course after its lesson total changed (a lesson or module
 * deleted or restored). A learner who has finished every lesson left completes at once,
 * with the notification and certificate; the others get their new percentage (OP96).
 */
export async function recalcCourseEnrolments(m: EntityManager, rollup: EnrolmentRollupService, courseId: string): Promise<void> {
  const rows: Array<{ id: string }> = await m.query(`SELECT id FROM enrolments WHERE course_id = $1`, [courseId]);
  for (const r of rows) await rollup.recompute(m, r.id);
}
