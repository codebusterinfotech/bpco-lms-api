"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.lessonProgressRow = lessonProgressRow;
const lesson_progress_entity_1 = require("../../entities/tenant/lesson-progress.entity");
async function lessonProgressRow(m, keys) {
    await m
        .createQueryBuilder()
        .insert()
        .into(lesson_progress_entity_1.LessonProgress)
        .values({ ...keys, status: 'in_progress' })
        .orIgnore()
        .execute();
    return m.getRepository(lesson_progress_entity_1.LessonProgress).findOneOrFail({
        where: { enrolmentId: keys.enrolmentId, lessonId: keys.lessonId },
        lock: { mode: 'pessimistic_write' },
    });
}
//# sourceMappingURL=lesson-progress-row.js.map