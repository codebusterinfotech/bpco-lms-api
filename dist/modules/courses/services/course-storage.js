"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WORKSPACE_STORAGE_SQL = exports.textBytes = void 0;
exports.recomputeCourseStorage = recomputeCourseStorage;
exports.assertRoomToRestore = assertRoomToRestore;
const common_1 = require("@nestjs/common");
const textBytes = (html) => Buffer.byteLength(html ?? '', 'utf8');
exports.textBytes = textBytes;
const COURSE_OWN_BYTES = `
  COALESCE(octet_length(c.full_description), 0)
  + CASE WHEN c.cover_image_url LIKE 'data:%' THEN octet_length(c.cover_image_url) ELSE 0 END
  + CASE WHEN c.thumbnail_url LIKE 'data:%' THEN octet_length(c.thumbnail_url) ELSE 0 END
  + CASE WHEN c.signatory_image_url_override LIKE 'data:%' THEN octet_length(c.signatory_image_url_override) ELSE 0 END`;
async function recomputeCourseStorage(m, courseId) {
    await m.query(`UPDATE courses c SET storage_bytes =
       (SELECT COALESCE(SUM(md.storage_bytes), 0) FROM modules md WHERE md.course_id = c.id AND md.deleted_at IS NULL)
       + ${COURSE_OWN_BYTES}
     WHERE c.id = $1`, [courseId]);
}
exports.WORKSPACE_STORAGE_SQL = `SELECT COALESCE(SUM(storage_bytes), 0)::bigint AS b FROM courses WHERE deleted_at IS NULL`;
async function assertRoomToRestore(m, limits, bytes) {
    if (bytes <= 0)
        return;
    const max = (await limits.usage()).storage.maxBytes;
    if (max === null)
        return;
    const used = await limits.storageUsed(m);
    if (used + bytes <= max)
        return;
    const gb = (b) => Math.round((b / 1024 ** 3) * 10) / 10;
    throw new common_1.ConflictException({
        code: 'STORAGE_FULL',
        message: `Restoring needs ${gb(bytes)} GB, but only ${gb(Math.max(0, max - used))} GB is free. Free up space or upgrade the plan.`,
        details: { neededBytes: bytes, usedBytes: used, maxBytes: max },
    });
}
//# sourceMappingURL=course-storage.js.map