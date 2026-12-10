// src/modules/courses/services/course-enrolments.ts
import { EntityManager } from 'typeorm';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';

/**
 * Re-rolls every enrolment on a course after its lesson total changed (a lesson or module
 * deleted or restored, OP96; a lesson added as required, switched Required on or off, or moved
 * to another module, OP169). A learner who has finished every required lesson left completes at
 * once, with the notification and certificate; the others get their new percentage. Only active
 * enrolments are recounted: a completed, cancelled or expired one keeps what it ended with (OP245).
 */
export async function recalcCourseEnrolments(m: EntityManager, rollup: EnrolmentRollupService, courseId: string): Promise<void> {
  const rows: Array<{ id: string }> = await m.query(`SELECT id FROM enrolments WHERE course_id = $1 AND status = 'active'`, [courseId]);
  for (const r of rows) await rollup.recompute(m, r.id);
}
