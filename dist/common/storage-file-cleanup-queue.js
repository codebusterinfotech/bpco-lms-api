"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.queueFileCleanup = queueFileCleanup;
const media_url_1 = require("./media-url");
async function queueFileCleanup(m, items) {
    let queued = 0;
    for (const it of items) {
        const key = (0, media_url_1.mediaKeyOf)(it.stored);
        if (!key)
            continue;
        await m.query(`INSERT INTO public.storage_file_cleanup (storage_key, schema_name, lesson_id, reason, not_before)
       VALUES ($1, current_schema(), $2, $3, now() + make_interval(days => $4))
       ON CONFLICT (storage_key) DO UPDATE
          SET reason = EXCLUDED.reason, schema_name = EXCLUDED.schema_name, lesson_id = EXCLUDED.lesson_id,
              state = 'waiting', attempts = 0, last_error = NULL, not_before = EXCLUDED.not_before
        WHERE public.storage_file_cleanup.state = 'kept'`, [key, it.lessonId, it.reason, it.afterDays]);
        queued++;
    }
    return queued;
}
//# sourceMappingURL=storage-file-cleanup-queue.js.map