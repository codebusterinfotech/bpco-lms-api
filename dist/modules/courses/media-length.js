"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mediaLengths = mediaLengths;
async function mediaLengths(m, lessonIds) {
    if (!lessonIds.length)
        return new Map();
    const rows = await m.query(`SELECT lesson_id, duration_seconds AS s FROM lesson_video WHERE lesson_id = ANY($1) AND duration_seconds IS NOT NULL
     UNION ALL
     SELECT lesson_id, duration_seconds AS s FROM lesson_audio WHERE lesson_id = ANY($1) AND duration_seconds IS NOT NULL`, [lessonIds]);
    return new Map(rows.map((r) => [String(r.lesson_id), Number(r.s)]));
}
//# sourceMappingURL=media-length.js.map