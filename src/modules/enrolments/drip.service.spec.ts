// src/modules/enrolments/drip.service.spec.ts
// LF4 (DEC-105): unlock days and dates count only in the scheduled modes, follow the course's
// granularity (module or lesson) and date basis (days after enrolment or fixed date), and
// "Scheduled + sequential" adds the sequential rule that matches the granularity.
import { Course } from '../../entities/tenant/course.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { DripService } from './drip.service';
import { addDays, dayInZone, startOfDayInZone } from '../../common/time-zone';

const DAY = 86_400_000;

describe('DripService scheduled unlock (LF4)', () => {
  const svc = new DripService();
  const enrolledAt = new Date(Date.now() - 2 * DAY); // enrolled 2 days ago

  const mod = (id: string, sort: number, offset: number | null = null, day: string | null = null) =>
    ({ id, sortOrder: sort, unlockOffsetDays: offset, unlockDate: day }) as CourseModule;
  const les = (id: string, moduleId: string, sort: number, extra: Partial<Lesson> = {}) =>
    ({ id, moduleId, sortOrder: sort, title: id, isRequired: true, unlockOffsetDays: null, unlockDate: null, ...extra }) as Lesson;
  const course = (dripMode: string, scheduleGranularity: string | null = null, scheduleDateMode: string | null = null) =>
    ({ id: 'c', dripMode, scheduleGranularity, scheduleDateMode }) as Course;

  const ctx = (c: Course, modules: CourseModule[], lessons: Lesson[], completed: string[] = []) =>
    svc.buildContext({ course: c, modules, flat: lessons, completed: new Set(completed), enrolledAt, timeZone: 'Asia/Kolkata' });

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
    // OP173: 12:00 AM (workspace time zone) on the 7th calendar day after the enrolment day.
    expect(lock.unlock_at).toBe(startOfDayInZone(addDays(dayInZone(enrolledAt, 'Asia/Kolkata'), 7), 'Asia/Kolkata').toISOString());
  });

  it('L4-03 Scheduled per lesson uses the lesson days and ignores the module value', () => {
    const lock = svc.evaluate(ctx(course('scheduled', 'lesson', 'relative_enrolment'), [m1, m2], [l1, l2]), l2);
    expect(lock.locked).toBe(false); // lesson: 1 day after enrolment, already passed
  });

  it('L4-04 the date basis decides which value counts: fixed date ignores days, days ignore a fixed date', () => {
    const future = dayInZone(new Date(Date.now() + 3 * DAY), 'Asia/Kolkata');
    const mDays = mod('m2', 1, 30, null);
    const mDate = mod('m2', 1, null, future);
    expect(svc.evaluate(ctx(course('scheduled', 'module', 'absolute'), [m1, mDays], [l1, l2]), l2).locked).toBe(false);
    const byDate = svc.evaluate(ctx(course('scheduled', 'module', 'absolute'), [m1, mDate], [l1, l2]), l2);
    expect(byDate.locked).toBe(true);
    expect(byDate.unlock_at).toBe(startOfDayInZone(future, 'Asia/Kolkata').toISOString());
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

// OP170 (DEC-218 Q5): a lesson the learner has completed is never locked again by any drip rule.
// OP203 (DEC-218 Q10 item 4): "Resume lesson" never points at a locked lesson.
describe('DripService completed lessons and resume (OP170, OP203)', () => {
  const svc = new DripService();
  const enrolledAt = new Date(Date.now() - 2 * DAY);
  const future = dayInZone(new Date(Date.now() + 5 * DAY), 'Asia/Kolkata');
  const mod = (id: string, sort: number, offset: number | null = null, day: string | null = null) =>
    ({ id, sortOrder: sort, unlockOffsetDays: offset, unlockDate: day }) as CourseModule;
  const les = (id: string, moduleId: string, sort: number, extra: Partial<Lesson> = {}) =>
    ({ id, moduleId, sortOrder: sort, title: id, isRequired: true, unlockOffsetDays: null, unlockDate: null, ...extra }) as Lesson;
  const course = (dripMode: string, scheduleGranularity: string | null = null, scheduleDateMode: string | null = null) =>
    ({ id: 'c', dripMode, scheduleGranularity, scheduleDateMode }) as Course;
  const ctx = (c: Course, modules: CourseModule[], lessons: Lesson[], completed: string[] = []) =>
    svc.buildContext({ course: c, modules, flat: lessons, completed: new Set(completed), enrolledAt, timeZone: 'Asia/Kolkata' });

  const m1 = mod('m1', 0);
  const m2 = mod('m2', 1);
  const a = les('a', 'm1', 0);
  const b = les('b', 'm1', 1);
  const c2 = les('c', 'm2', 0);

  it('OP170-01 a completed lesson stays open under Sequential by lesson when an earlier required lesson is not done', () => {
    // "a" was added later as required; "b" was completed before that.
    const k = ctx(course('sequential_lesson'), [m1], [a, b], ['b']);
    expect(svc.evaluate(k, b).locked).toBe(false);
    expect(svc.evaluate(ctx(course('sequential_lesson'), [m1], [a, b]), b).locked).toBe(true); // not done: still follows the rule
  });

  it('OP170-02 a completed lesson stays open under Sequential by module', () => {
    const k = ctx(course('sequential_module'), [m1, m2], [a, b, c2], ['c']);
    expect(svc.evaluate(k, c2).locked).toBe(false);
  });

  it('OP170-03 a completed lesson stays open under a date lock that has not come yet (days and fixed date)', () => {
    const byDays = mod('m2', 1, 30);
    const byDate = mod('m2', 1, null, future);
    expect(svc.evaluate(ctx(course('scheduled', 'module', 'relative_enrolment'), [m1, byDays], [a, c2], ['c']), c2).locked).toBe(false);
    expect(svc.evaluate(ctx(course('scheduled', 'module', 'absolute'), [m1, byDate], [a, c2], ['c']), c2).locked).toBe(false);
    // The same lesson not done is still date locked.
    expect(svc.evaluate(ctx(course('scheduled', 'module', 'absolute'), [m1, byDate], [a, c2]), c2).locked).toBe(true);
  });

  it('OP170-04 a completed lesson stays open when both gates would lock it', () => {
    const byDays = mod('m2', 1, 30);
    const k = ctx(course('scheduled_and_sequential', 'module', 'relative_enrolment'), [m1, byDays], [a, c2], ['c']);
    expect(svc.evaluate(k, c2).locked).toBe(false);
  });

  it('OP203-01 Resume skips the last opened lesson when it is locked and goes to the first open, unfinished lesson', () => {
    // After a switch to Sequential by lesson: "b" (last opened, not done) is locked behind "a".
    const k = ctx(course('sequential_lesson'), [m1], [a, b]);
    expect(svc.resumeLesson(k, 'b')?.id).toBe('a');
  });

  it('OP203-02 Resume keeps the last opened lesson while it is open and not done (LF80)', () => {
    const k = ctx(course('free'), [m1], [a, b]);
    expect(svc.resumeLesson(k, 'b')?.id).toBe('b');
  });

  it('OP203-03 nothing unfinished is open: Resume goes to the first unfinished lesson (its lock page)', () => {
    // "a" done; "b" and "c" both wait for a date that has not come.
    const later = mod('m1', 0, 30);
    const laterB = mod('m2', 1, 30);
    const k = ctx(course('scheduled', 'module', 'relative_enrolment'), [later, laterB], [a, b, c2], ['a']);
    expect(svc.evaluate(k, b).locked).toBe(true);
    expect(svc.evaluate(k, c2).locked).toBe(true);
    expect(svc.resumeLesson(k, 'c')?.id).toBe('b');
  });
});

// OP174, OP173 (DEC-218 Q6, Q7): dates open at 12:00 AM in the workspace time zone; days after
// enrolment are calendar days from the enrolment day. OP171 (DEC-218 Q10): the Prerequisites card
// lists the required lessons that really block, in course order, across modules.
describe('DripService workspace time zone and prerequisites (OP174, OP173, OP171)', () => {
  const svc = new DripService();
  const mod = (id: string, sort: number, offset: number | null = null, day: string | null = null) =>
    ({ id, sortOrder: sort, unlockOffsetDays: offset, unlockDate: day }) as CourseModule;
  const les = (id: string, moduleId: string, sort: number, extra: Partial<Lesson> = {}) =>
    ({ id, moduleId, sortOrder: sort, title: id, isRequired: true, unlockOffsetDays: null, unlockDate: null, ...extra }) as Lesson;
  const course = (dripMode: string, scheduleGranularity: string | null = null, scheduleDateMode: string | null = null) =>
    ({ id: 'c', dripMode, scheduleGranularity, scheduleDateMode }) as Course;
  const ctx = (c: Course, modules: CourseModule[], lessons: Lesson[], o: { completed?: string[]; enrolledAt?: Date; timeZone?: string } = {}) =>
    svc.buildContext({
      course: c, modules, flat: lessons, completed: new Set(o.completed ?? []),
      enrolledAt: o.enrolledAt ?? new Date(), timeZone: o.timeZone ?? 'Asia/Kolkata',
    });
  const m1 = mod('m1', 0);

  it('OP174-01 a fixed date opens at 12:00 AM in the workspace time zone (India and New York)', () => {
    const l = les('l', 'm1', 0, { unlockDate: '2099-11-29' } as Partial<Lesson>);
    const fixed = course('scheduled', 'lesson', 'absolute');
    expect(svc.evaluate(ctx(fixed, [m1], [l], { timeZone: 'Asia/Kolkata' }), l).unlock_at).toBe('2099-11-28T18:30:00.000Z');
    expect(svc.evaluate(ctx(fixed, [m1], [l], { timeZone: 'America/New_York' }), l).unlock_at).toBe('2099-11-29T05:00:00.000Z');
  });

  it('OP174-02 changing the workspace time zone keeps the same calendar day; a past day is open', () => {
    const m2 = mod('m2', 1, null, '2099-03-14');
    const l = les('l', 'm2', 0);
    const fixed = course('scheduled', 'module', 'absolute');
    for (const tz of ['Asia/Kolkata', 'America/New_York', 'Europe/London']) {
      const lock = svc.evaluate(ctx(fixed, [m1, m2], [l], { timeZone: tz }), l);
      expect(dayInZone(new Date(lock.unlock_at!), tz)).toBe('2099-03-14');
      expect(new Date(lock.unlock_at!).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })).toBe('12:00 AM');
    }
    const past = les('p', 'm1', 0, { unlockDate: '2020-01-01' } as Partial<Lesson>);
    expect(svc.evaluate(ctx(course('scheduled', 'lesson', 'absolute'), [m1], [past]), past).locked).toBe(false);
  });

  it('OP173-01 enrolled at 1:34 AM with 7 days: opens at 12:00 AM on the 7th day, not at 1:34 AM', () => {
    const enrolledAt = new Date('2099-11-30T20:04:00.000Z'); // 1 Dec 2099, 1:34 AM in India
    const l = les('l', 'm1', 0, { unlockOffsetDays: 7 });
    const lock = svc.evaluate(ctx(course('scheduled', 'lesson', 'relative_enrolment'), [m1], [l], { enrolledAt }), l);
    expect(lock.unlock_at).toBe('2099-12-07T18:30:00.000Z'); // 8 Dec 2099, 12:00 AM in India
  });

  it('OP173-02 the enrolment day is judged in the workspace time zone', () => {
    const enrolledAt = new Date('2099-11-30T20:04:00.000Z'); // still 30 Nov in New York
    const l = les('l', 'm1', 0, { unlockOffsetDays: 7 });
    const lock = svc.evaluate(ctx(course('scheduled', 'lesson', 'relative_enrolment'), [m1], [l], { enrolledAt, timeZone: 'America/New_York' }), l);
    expect(lock.unlock_at).toBe('2099-12-07T05:00:00.000Z'); // 7 Dec 2099, 12:00 AM in New York
  });

  it('OP173-03 0 days opens straight away', () => {
    const l = les('l', 'm1', 0, { unlockOffsetDays: 0 });
    expect(svc.evaluate(ctx(course('scheduled', 'lesson', 'relative_enrolment'), [m1], [l], { enrolledAt: new Date() }), l).locked).toBe(false);
  });

  const titles = (lock: ReturnType<DripService['evaluate']>) => lock.prerequisites.map((p) => `${p.title}${p.completed ? ' (done)' : ''}`);

  it('OP171-01 by module, blocker in Module 1: the card lists Module 1 required lessons, not Module 2', () => {
    const m2 = mod('m2', 1);
    const intro = les('intro', 'm1', 0);
    const extra = les('extra', 'm1', 1, { isRequired: false });
    const key = les('key', 'm1', 2);
    const case1 = les('case1', 'm2', 0);
    const case2 = les('case2', 'm2', 1);
    const k = ctx(course('sequential_module'), [m1, m2], [intro, extra, key, case1, case2], { completed: ['intro'] });
    for (const target of [case1, case2]) {
      const lock = svc.evaluate(k, target);
      expect(lock.blocking_lesson?.id).toBe('key');
      expect(titles(lock)).toEqual(['key']);
      expect(lock.prerequisites_progress).toEqual({ completed: 0, total: 1 });
    }
  });

  it('OP171-02 by lesson: optional lessons are never listed and the list crosses into earlier modules', () => {
    const m2 = mod('m2', 1);
    const a = les('a', 'm1', 0);
    const b = les('b', 'm1', 1);
    const opt = les('opt', 'm1', 2, { isRequired: false });
    const c = les('c', 'm2', 0);
    const d = les('d', 'm2', 1);
    const lock = svc.evaluate(ctx(course('sequential_lesson'), [m1, m2], [a, b, opt, c, d], { completed: ['a'] }), d);
    expect(lock.blocking_lesson?.id).toBe('b');
    expect(titles(lock)).toEqual(['b', 'c']);
    expect(lock.prerequisites_progress).toEqual({ completed: 0, total: 2 });
  });

  it('OP171-03 a lesson done after a drip change is listed as done, and the card is never all done while locked', () => {
    const a = les('a', 'm1', 0);
    const b = les('b', 'm1', 1);
    const c = les('c', 'm1', 2);
    const lock = svc.evaluate(ctx(course('sequential_lesson'), [m1], [a, b, c], { completed: ['b'] }), c);
    expect(titles(lock)).toEqual(['a', 'b (done)']);
    expect(lock.prerequisites_progress).toEqual({ completed: 1, total: 2 });
  });
});
