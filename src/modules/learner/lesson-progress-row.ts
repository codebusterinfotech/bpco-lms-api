// src/modules/learner/lesson-progress-row.ts
import { EntityManager } from 'typeorm';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';

/**
 * OP226: the learner's progress row for one lesson, created when missing and read with a row lock.
 *
 * "Look for it, insert it if missing" let two requests at the same moment (two tabs, a quick
 * reload, a save while the lesson opens) both insert, and the second failed on the
 * one-row-per-enrolment-and-lesson rule ("We couldn't load this lesson"). Here the insert does
 * nothing when the row is already there, and the lock makes a second request wait until the
 * first one's transaction ends, so it reads the finished row (a lesson completed on opening is
 * then not completed twice). Every caller runs inside its request's transaction, so an error
 * later in the request also takes the new row back out.
 *
 * Every path takes this row's lock before it writes the enrolment, so the order is always the
 * same and two requests cannot lock each other.
 */
export async function lessonProgressRow(
  m: EntityManager,
  keys: { enrolmentId: string; lessonId: string; userId: string; courseId: string },
): Promise<LessonProgress> {
  await m
    .createQueryBuilder()
    .insert()
    .into(LessonProgress)
    .values({ ...keys, status: 'in_progress' })
    .orIgnore()
    .execute();
  return m.getRepository(LessonProgress).findOneOrFail({
    where: { enrolmentId: keys.enrolmentId, lessonId: keys.lessonId },
    lock: { mode: 'pessimistic_write' },
  });
}
