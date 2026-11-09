// src/modules/enrolments/drip.service.spec.ts
// LF4 (DEC-105): unlock days and dates count only in the scheduled modes, follow the course's
// granularity (module or lesson) and date basis (days after enrolment or fixed date), and
// "Scheduled + sequential" adds the sequential rule that matches the granularity.
import { Course } from '../../entities/tenant/course.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { DripService } from './drip.service';

const DAY = 86_400_000;

describe('DripService scheduled unlock (LF4)', () => {
  const svc = new DripService();
  const enrolledAt = new Date(Date.now() - 2 * DAY); // enrolled 2 days ago

  const mod = (id: string, sort: number, offset: number | null = null, abs: Date | null = null) =>
    ({ id, sortOrder: sort, unlockOffsetDays: offset, unlockAbsoluteAt: abs }) as CourseModule;
  const les = (id: string, moduleId: string, sort: number, extra: Partial<Lesson> = {}) =>
    ({ id, moduleId, sortOrder: sort, title: id, isRequired: true, unlockOffsetDays: null, unlockAbsoluteAt: null, ...extra }) as Lesson;
  const course = (dripMode: string, scheduleGranularity: string | null = null, scheduleDateMode: string | null = null) =>
    ({ id: 'c', dripMode, scheduleGranularity, scheduleDateMode }) as Course;

  const ctx = (c: Course, modules: CourseModule[], lessons: Lesson[], completed: string[] = []) =>
    svc.buildContext({ course: c, modules, flat: lessons, completed: new Set(completed), enrolledAt });

  // Module 2 unlocks 7 days after enrolment (5 days from now); its lesson L2 has its own 1-day value.
  const m1 = mod('m1', 0);
  const m2 = mod('m2', 1, 7);
  const l1 = les('l1', 'm1', 0);
  const l2 = les('l2', 'm2', 0, { unlockOffsetDays: 1 });

  it('L4-01 Free, Sequential by lesson and by module ignore saved unlock days', () => {
    for (const mode of ['free', 'sequential_lesson', 'sequential_module']) {
      const lock = svc.evaluate(ctx(course(mode, 'module', 'relative_enrolment'), [m1, m2], [l1, l2], ['l1']), l2);
      expect({ mode, locked: lock.locked }).toEqual({ mode, locked: false });
    }
  });

  it('L4-02 Scheduled per module uses the module days and ignores the lesson value', () => {
    const lock = svc.evaluate(ctx(course('scheduled', 'module', 'relative_enrolment'), [m1, m2], [l1, l2]), l2);
    expect(lock.locked).toBe(true);
    // LF53: the fixed value the learner app knows; the date travels in unlock_at.
    expect(lock.lock_reason).toBe('unlocks_on_date');
    expect(new Date(lock.unlock_at!).getTime()).toBe(enrolledAt.getTime() + 7 * DAY);
  });

  it('L4-03 Scheduled per lesson uses the lesson days and ignores the module value', () => {
    const lock = svc.evaluate(ctx(course('scheduled', 'lesson', 'relative_enrolment'), [m1, m2], [l1, l2]), l2);
    expect(lock.locked).toBe(false); // lesson: 1 day after enrolment, already passed
  });

  it('L4-04 the date basis decides which value counts: fixed date ignores days, days ignore a fixed date', () => {
    const future = new Date(Date.now() + 3 * DAY);
    const mDays = mod('m2', 1, 30, null);
    const mDate = mod('m2', 1, null, future);
    expect(svc.evaluate(ctx(course('scheduled', 'module', 'absolute'), [m1, mDays], [l1, l2]), l2).locked).toBe(false);
    const byDate = svc.evaluate(ctx(course('scheduled', 'module', 'absolute'), [m1, mDate], [l1, l2]), l2);
    expect(byDate.locked).toBe(true);
    expect(new Date(byDate.unlock_at!).getTime()).toBe(future.getTime());
    expect(svc.evaluate(ctx(course('scheduled', 'module', 'relative_enrolment'), [m1, mDate], [l1, l2]), l2).locked).toBe(false);
  });

  it('L4-05 Scheduled + sequential per module also waits for the previous module', () => {
    const open = mod('m2', 1, 0); // day already reached
    const lock = svc.evaluate(ctx(course('scheduled_and_sequential', 'module', 'relative_enrolment'), [m1, open], [l1, l2]), l2);
    expect(lock.locked).toBe(true);
    expect(lock.lock_reason).toBe('prev_lesson_incomplete');
    expect(svc.evaluate(ctx(course('scheduled_and_sequential', 'module', 'relative_enrolment'), [m1, open], [l1, l2], ['l1']), l2).locked).toBe(false);
  });

  it('L4-06 Scheduled + sequential per lesson waits for the lesson before it, inside the same module', () => {
    const a = les('a', 'm1', 0);
    const b = les('b', 'm1', 1);
    const lock = svc.evaluate(ctx(course('scheduled_and_sequential', 'lesson', 'relative_enrolment'), [m1], [a, b]), b);
    expect(lock.locked).toBe(true);
    expect(lock.blocking_lesson?.id).toBe('a');
  });

  it('L4-07 both gates: the reason says both while the day has not come and the previous item is open', () => {
    const lock = svc.evaluate(ctx(course('scheduled_and_sequential', 'module', 'relative_enrolment'), [m1, m2], [l1, l2]), l2);
    expect(lock.lock_reason).toBe('prev_lesson_and_date');
  });

  it('L4-08 an optional lesson never blocks the sequential part', () => {
    const a = les('a', 'm1', 0, { isRequired: false });
    const b = les('b', 'm1', 1);
    expect(svc.evaluate(ctx(course('scheduled_and_sequential', 'lesson', 'relative_enrolment'), [m1], [a, b]), b).locked).toBe(false);
  });
});
