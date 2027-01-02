"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recalcCourseEnrolments = recalcCourseEnrolments;
async function recalcCourseEnrolments(m, rollup, courseId) {
    const rows = await m.query(`SELECT id FROM enrolments WHERE course_id = $1 AND status = 'active'`, [courseId]);
    for (const r of rows)
        await rollup.recompute(m, r.id);
}
//# sourceMappingURL=course-enrolments.js.map