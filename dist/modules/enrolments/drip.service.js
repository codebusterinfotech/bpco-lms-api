"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DripService = void 0;
const common_1 = require("@nestjs/common");
const course_module_entity_1 = require("../../entities/tenant/course-module.entity");
const lesson_entity_1 = require("../../entities/tenant/lesson.entity");
const lesson_progress_entity_1 = require("../../entities/tenant/lesson-progress.entity");
const time_zone_1 = require("../../common/time-zone");
const workspace_time_zone_1 = require("../../common/workspace-time-zone");
const SCHEDULED_MODES = ['scheduled', 'scheduled_and_sequential'];
let DripService = class DripService {
    buildContext(input) {
        const byModule = new Map();
        for (const l of input.flat) {
            const arr = byModule.get(l.moduleId) ?? [];
            arr.push(l);
            byModule.set(l.moduleId, arr);
        }
        return { ...input, byModule };
    }
    async contextFor(m, enrolment, course) {
        const modules = await m.getRepository(course_module_entity_1.CourseModule).find({ where: { courseId: course.id }, order: { sortOrder: 'ASC' } });
        const lessons = await m.getRepository(lesson_entity_1.Lesson).find({ where: { courseId: course.id }, order: { sortOrder: 'ASC' } });
        const flat = [];
        const byMod = new Map();
        for (const l of lessons) {
            const a = byMod.get(l.moduleId) ?? [];
            a.push(l);
            byMod.set(l.moduleId, a);
        }
        for (const mod of modules)
            flat.push(...(byMod.get(mod.id) ?? []));
        const completed = new Set((await m.getRepository(lesson_progress_entity_1.LessonProgress).find({ where: { enrolmentId: enrolment.id, status: 'completed' }, select: { lessonId: true } })).map((p) => p.lessonId));
        const timeZone = await (0, workspace_time_zone_1.workspaceTimeZone)(m);
        return this.buildContext({ course, modules, flat, completed, enrolledAt: enrolment.enrolledAt, timeZone });
    }
    resumeLesson(ctx, lastOpenedId) {
        const open = (l) => !ctx.completed.has(l.id) && !this.evaluate(ctx, l).locked;
        const last = ctx.flat.find((l) => l.id === lastOpenedId);
        if (!last)
            return ctx.flat.find(open) ?? null;
        if (!ctx.completed.has(last.id)) {
            if (!this.evaluate(ctx, last).locked)
                return last;
            return ctx.flat.find(open) ?? ctx.flat.find((l) => !ctx.completed.has(l.id)) ?? last;
        }
        const i = ctx.flat.indexOf(last);
        return ctx.flat.slice(i + 1).find(open) ?? ctx.flat.slice(0, i).find(open) ?? last;
    }
    evaluate(ctx, lesson) {
        const unblocked = {
            locked: false,
            lock_reason: null,
            unlock_at: null,
            blocking_lesson: null,
            prerequisites: [],
            prerequisites_progress: { completed: 0, total: 0 },
        };
        if (ctx.completed.has(lesson.id))
            return unblocked;
        const unlockAt = this.unlockAt(ctx, lesson);
        const dateLocked = !!unlockAt && unlockAt.getTime() > Date.now();
        const blocking = this.sequentialBlocker(ctx, lesson);
        const seqLocked = !!blocking;
        if (!dateLocked && !seqLocked)
            return unblocked;
        let reason;
        if (seqLocked && dateLocked)
            reason = 'prev_lesson_and_date';
        else if (seqLocked)
            reason = 'prev_lesson_incomplete';
        else
            reason = 'unlocks_on_date';
        const prereqs = seqLocked ? this.prerequisites(ctx, lesson, blocking) : [];
        return {
            locked: true,
            lock_reason: reason,
            unlock_at: dateLocked ? unlockAt.toISOString() : null,
            blocking_lesson: blocking ? { id: blocking.id, title: blocking.title } : null,
            prerequisites: prereqs,
            prerequisites_progress: {
                completed: prereqs.filter((p) => p.completed).length,
                total: prereqs.length,
            },
        };
    }
    unlockAt(ctx, lesson) {
        const c = ctx.course;
        if (!SCHEDULED_MODES.includes(c.dripMode))
            return null;
        const source = c.scheduleGranularity === 'module' ? ctx.modules.find((x) => x.id === lesson.moduleId)
            : c.scheduleGranularity === 'lesson' ? lesson
                : null;
        if (!source)
            return null;
        const tz = (0, time_zone_1.zoneOrDefault)(ctx.timeZone);
        if (c.scheduleDateMode === 'absolute') {
            return source.unlockDate ? (0, time_zone_1.startOfDayInZone)(source.unlockDate, tz) : null;
        }
        if (c.scheduleDateMode === 'relative_enrolment' && source.unlockOffsetDays != null) {
            return (0, time_zone_1.startOfDayInZone)((0, time_zone_1.addDays)((0, time_zone_1.dayInZone)(ctx.enrolledAt, tz), source.unlockOffsetDays), tz);
        }
        return null;
    }
    sequentialMode(ctx) {
        return ctx.course.dripMode === 'scheduled_and_sequential'
            ? ctx.course.scheduleGranularity === 'lesson' ? 'sequential_lesson' : 'sequential_module'
            : ctx.course.dripMode;
    }
    sequentialBlocker(ctx, lesson) {
        const mode = this.sequentialMode(ctx);
        if (mode === 'sequential_lesson') {
            const idx = ctx.flat.findIndex((l) => l.id === lesson.id);
            for (let i = 0; i < idx; i++) {
                const prior = ctx.flat[i];
                if (prior.isRequired && !ctx.completed.has(prior.id))
                    return prior;
            }
            return null;
        }
        if (mode === 'sequential_module') {
            const modIdx = ctx.modules.findIndex((mo) => mo.id === lesson.moduleId);
            for (let i = 0; i < modIdx; i++) {
                const priorMod = ctx.modules[i];
                for (const pl of ctx.byModule.get(priorMod.id) ?? []) {
                    if (pl.isRequired && !ctx.completed.has(pl.id))
                        return pl;
                }
            }
            return null;
        }
        return null;
    }
    prerequisites(ctx, lesson, blocking) {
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
};
exports.DripService = DripService;
exports.DripService = DripService = __decorate([
    (0, common_1.Injectable)()
], DripService);
//# sourceMappingURL=drip.service.js.map