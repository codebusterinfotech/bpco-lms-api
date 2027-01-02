"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.queueBunnyCleanup = queueBunnyCleanup;
async function queueBunnyCleanup(m, items) {
    for (const it of items) {
        if (!it.videoId)
            continue;
        await m.query(`INSERT INTO public.bunny_video_cleanup (bunny_video_id, schema_name, lesson_id, reason)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (bunny_video_id) DO UPDATE
          SET reason = EXCLUDED.reason, schema_name = EXCLUDED.schema_name, lesson_id = EXCLUDED.lesson_id,
              state = 'waiting', attempts = 0, last_error = NULL, not_before = now()
        WHERE public.bunny_video_cleanup.state = 'kept'`, [it.videoId, it.schema, it.lessonId, it.reason]);
    }
}
//# sourceMappingURL=bunny-cleanup-queue.js.map