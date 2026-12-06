// src/modules/enrolments/drip.service.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Course } from '../../entities/tenant/course.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { addDays, dayInZone, startOfDayInZone, zoneOrDefault } from '../../common/time-zone';

export interface DripContext {
  course: Course;
  modules: CourseModule[]; // ordered by sort_order
  flat: Lesson[]; // ordered: module order, then lesson sort_order within module
  byModule: Map<string, Lesson[]>;
  completed: Set<string>; // completed lesson ids
  enrolledAt: Date;
  /** OP174, OP173: the workspace time zone; unlock days start at 12:00 AM in it. */
  timeZone: string;
}

export interface LockState {
  locked: boolean;
  lock_reason: string | null;
  unlock_at: string | null;
  blocking_lesson: { id: string; title: string } | null;
  prerequisites: Array<{
    id: string;
    title: string;
    content_type: string;
    duration_estimate_minutes: number | null;
    position: number;
    completed: boolean;
  }>;
  prerequisites_progress: { completed: number; total: number };
}

/**
 * Drip / lesson-unlock evaluation (M4 §5/§6/§7). Combines two independent gates:
 *
 *  - Sequential gate — driven by `course.drip_mode`:
 *      `sequential_lesson` locks a lesson until every prior REQUIRED lesson (in
 *      flat course order) is complete; `sequential_module` locks until every
 *      lesson of prior modules is complete; `free` never gates on sequence.
 *  - Date gate (scheduled modes only, LF4) — a lesson/module `unlock_date` (a calendar day), or
 *      `unlock_offset_days` calendar days after the enrolment day, still in the future. Both open
 *      at 12:00 AM in the workspace time zone (OP174, OP173, DEC-218 Q6, Q7).
 *
 * When both gates fire the reason is `prev_lesson_and_date`; date-only is
 * `unlocks_on_date` (the date is in `unlock_at`); sequence-only is `prev_lesson_incomplete`.
 */
/** Drip modes in which unlock days and dates count (LF4). */
const SCHEDULED_MODES = ['scheduled', 'scheduled_and_sequential'];

@Injectable()
export class DripService {
  buildContext(input: Omit<DripContext, 'byModule'>): DripContext {
    const byModule = new Map<string, Lesson[]>();
    for (const l of input.flat) {
      const arr = byModule.get(l.moduleId) ?? [];
      arr.push(l);
      byModule.set(l.moduleId, arr);
    }
    return { ...input, byModule };
  }

  /** The context for one enrolment: the course's modules and lessons in order, and what is completed. */
  async contextFor(m: EntityManager, enrolment: Enrolment, course: Course): Promise<DripContext> {
    const modules = await m.getRepository(CourseModule).find({ where: { courseId: course.id }, order: { sortOrder: 'ASC' } });
    const lessons = await m.getRepository(Lesson).find({ where: { courseId: course.id }, order: { sortOrder: 'ASC' } });
    const flat: Lesson[] = [];
    const byMod = new Map<string, Lesson[]>();
    for (const l of lessons) { const a = byMod.get(l.moduleId) ?? []; a.push(l); byMod.set(l.moduleId, a); }
    for (const mod of modules) flat.push(...(byMod.get(mod.id) ?? []));
    const completed = new Set(
      (await m.getRepository(LessonProgress).find({ where: { enrolmentId: enrolment.id, status: 'completed' }, select: { lessonId: true } })).map((p) => p.lessonId),
    );
    const timeZone = zoneOrDefault(
      ((await m.query(`SELECT timezone_display tz FROM tenant_settings LIMIT 1`)) as Array<{ tz: string | null }>)[0]?.tz,
    );
    return this.buildContext({ course, modules, flat, completed, enrolledAt: enrolment.enrolledAt, timeZone });
  }

  /**
   * LF80 (user 2026-11-13, A): the lesson to send the learner back to. The last lesson
   * opened while it is not done; once it is done, the next lesson after it in course order
   * that is neither done nor locked (else the first such from the start); when every lesson
   * is done, the last one opened. Never opened (or it was removed): the first open lesson.
   */
  resumeLesson(ctx: DripContext, lastOpenedId: string | null): Lesson | null {
    const open = (l: Lesson) => !ctx.completed.has(l.id) && !this.evaluate(ctx, l).locked;
    const last = ctx.flat.find((l) => l.id === lastOpenedId);
    if (!last) return ctx.flat.find(open) ?? null;
    if (!ctx.completed.has(last.id)) {
      if (!this.evaluate(ctx, last).locked) return last;
      // OP203 (DEC-218 Q10 item 4): a drip change locked it; go to the first open, unfinished lesson.
      // When none is open, the first unfinished one, so its lock page says when it opens (user 2026-12-03, a).
      return ctx.flat.find(open) ?? ctx.flat.find((l) => !ctx.completed.has(l.id)) ?? last;
    }
    const i = ctx.flat.indexOf(last);
    return ctx.flat.slice(i + 1).find(open) ?? ctx.flat.slice(0, i).find(open) ?? last;
  }

  evaluate(ctx: DripContext, lesson: Lesson): LockState {
    const unblocked: LockState = {
      locked: false,
      lock_reason: null,
      unlock_at: null,
      blocking_lesson: null,
      prerequisites: [],
      prerequisites_progress: { completed: 0, total: 0 },
    };

    // OP170 (DEC-218 Q5): a lesson the learner has completed is never locked again by any drip
    // rule (a later drip change, a new required lesson, a date). Closed enrolments are decided
    // before this by the course's "After access ends" setting (learner runtime accessEnded).
    if (ctx.completed.has(lesson.id)) return unblocked;

    const unlockAt = this.unlockAt(ctx, lesson);
    const dateLocked = !!unlockAt && unlockAt.getTime() > Date.now();

    const blocking = this.sequentialBlocker(ctx, lesson);
    const seqLocked = !!blocking;

    if (!dateLocked && !seqLocked) return unblocked;

    let reason: string;
    if (seqLocked && dateLocked) reason = 'prev_lesson_and_date';
    else if (seqLocked) reason = 'prev_lesson_incomplete';
    else reason = 'unlocks_on_date'; // LF53: the learner app's value; the date is in unlock_at

    const prereqs = seqLocked ? this.prerequisites(ctx, lesson, blocking!) : [];
    return {
      locked: true,
      lock_reason: reason,
      unlock_at: dateLocked ? unlockAt!.toISOString() : null,
      blocking_lesson: blocking ? { id: blocking.id, title: blocking.title } : null,
      prerequisites: prereqs,
      prerequisites_progress: {
        completed: prereqs.filter((p) => p.completed).length,
        total: prereqs.length,
      },
    };
  }

  // ---- helpers --------------------------------------------------------------

  /**
   * The unlock date for a lesson (LF4, DEC-105). Dates count only in the scheduled modes,
   * only at the course's granularity (module or lesson) and only for its date basis
   * (days after enrolment, or a fixed date). Saved values in other modes are kept but ignored.
   */
  private unlockAt(ctx: DripContext, lesson: Lesson): Date | null {
    const c = ctx.course;
    if (!SCHEDULED_MODES.includes(c.dripMode)) return null;
    const source =
      c.scheduleGranularity === 'module' ? ctx.modules.find((x) => x.id === lesson.moduleId)
      : c.scheduleGranularity === 'lesson' ? lesson
      : null;
    if (!source) return null;
    const tz = zoneOrDefault(ctx.timeZone);
    if (c.scheduleDateMode === 'absolute') {
      // OP174: everyone gets the same moment, 12:00 AM of that day in the workspace time zone.
      return source.unlockDate ? startOfDayInZone(source.unlockDate, tz) : null;
    }
    if (c.scheduleDateMode === 'relative_enrolment' && source.unlockOffsetDays != null) {
      // OP173: N calendar days after the enrolment day, at 12:00 AM (0 = the enrolment day itself).
      return startOfDayInZone(addDays(dayInZone(ctx.enrolledAt, tz), source.unlockOffsetDays), tz);
    }
    return null;
  }

  /** The sequential rule in force: "Scheduled + sequential" takes the one matching its granularity (LF4, DEC-105). */
  private sequentialMode(ctx: DripContext): string {
    return ctx.course.dripMode === 'scheduled_and_sequential'
      ? ctx.course.scheduleGranularity === 'lesson' ? 'sequential_lesson' : 'sequential_module'
      : ctx.course.dripMode;
  }

  /** The first prior lesson that blocks this one under the sequential mode. */
  private sequentialBlocker(ctx: DripContext, lesson: Lesson): Lesson | null {
    const mode = this.sequentialMode(ctx);
    if (mode === 'sequential_lesson') {
      const idx = ctx.flat.findIndex((l) => l.id === lesson.id);
      for (let i = 0; i < idx; i++) {
        const prior = ctx.flat[i];
        if (prior.isRequired && !ctx.completed.has(prior.id)) return prior;
      }
      return null;
    }
    if (mode === 'sequential_module') {
      const modIdx = ctx.modules.findIndex((mo) => mo.id === lesson.moduleId);
      for (let i = 0; i < modIdx; i++) {
        const priorMod = ctx.modules[i];
        for (const pl of ctx.byModule.get(priorMod.id) ?? []) {
          if (pl.isRequired && !ctx.completed.has(pl.id)) return pl;
        }
      }
      return null;
    }
    return null; // free (or unknown) → no sequential gate
  }

  /**
   * OP171 (DEC-218 Q10): the required lessons that stand between the learner and this lesson, in
   * course order and across modules: from the first unfinished one (the blocker) up to the last
   * lesson the sequential rule waits for (by lesson: the one just before this lesson; by module:
   * the end of the earlier modules). Optional lessons never block, so they are never listed. A
   * lesson after the blocker that is already done (before a drip change) shows as done.
   */
  private prerequisites(ctx: DripContext, lesson: Lesson, blocking: Lesson) {
    const from = ctx.flat.findIndex((l) => l.id === blocking.id);
    const byModule = ctx.flat.findIndex((l) => l.moduleId === lesson.moduleId);
    const upTo = this.sequentialMode(ctx) === 'sequential_module' ? byModule : ctx.flat.findIndex((l) => l.id === lesson.id);
    return ctx.flat
      .slice(from, upTo)
      .filter((l) => l.isRequired)
      .map((l, i) => ({
        id: l.id,
        title: l.title,
        content_type: l.contentType,
        duration_estimate_minutes: l.estimatedDurationMinutes,
        position: i + 1,
        completed: ctx.completed.has(l.id),
      }));
  }
}
