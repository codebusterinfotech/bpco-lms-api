"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LAST_REQUIRED_LESSON_MESSAGE = void 0;
exports.wouldLeaveNoRequiredLesson = wouldLeaveNoRequiredLesson;
exports.assertRequiredLessonLeft = assertRequiredLessonLeft;
const common_1 = require("@nestjs/common");
const course_entity_1 = require("../../../entities/tenant/course.entity");
exports.LAST_REQUIRED_LESSON_MESSAGE = 'A published course needs at least one required lesson, or no learner can complete it. Make another lesson required first.';
async function wouldLeaveNoRequiredLesson(m, courseId, leaving) {
    if (leaving.length === 0)
        return false;
    const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId }, select: { id: true, status: true } });
    if (course?.status !== 'published')
        return false;
    const [{ leavingRequired, left }] = await m.query(`SELECT COUNT(*) FILTER (WHERE id = ANY($2::uuid[]))::int AS "leavingRequired",
            COUNT(*) FILTER (WHERE NOT (id = ANY($2::uuid[])))::int AS "left"
       FROM lessons WHERE course_id = $1 AND is_required = true AND deleted_at IS NULL`, [courseId, leaving]);
    return leavingRequired > 0 && left === 0;
}
async function assertRequiredLessonLeft(m, courseId, leaving) {
    if (await wouldLeaveNoRequiredLesson(m, courseId, leaving))
        throw new common_1.ConflictException({ error: { code: 'last_required_lesson', message: exports.LAST_REQUIRED_LESSON_MESSAGE } });
}
//# sourceMappingURL=required-lessons.js.map