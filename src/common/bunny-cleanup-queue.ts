// src/common/bunny-cleanup-queue.ts
import { EntityManager } from 'typeorm';

export type BunnyCleanupReason = 'replaced' | 'abandoned' | 'lesson_deleted' | 'workspace_deleted';

/**
 * LF73: hands Bunny Stream videos to the clean-up queue (public.bunny_video_cleanup);
 * BunnyCleanupService deletes them. A video already queued is left as it is, except one
 * the safety check `kept` earlier: it waits again, since it may no longer be in use.
 * Plain SQL, so the courses module and the workspace purge (internal module) share it.
 */
export async function queueBunnyCleanup(
  m: EntityManager,
  items: Array<{ videoId: string; schema: string | null; lessonId: string | null; reason: BunnyCleanupReason }>,
): Promise<void> {
  for (const it of items) {
    if (!it.videoId) continue;
    await m.query(
      `INSERT INTO public.bunny_video_cleanup (bunny_video_id, schema_name, lesson_id, reason)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (bunny_video_id) DO UPDATE
          SET reason = EXCLUDED.reason, schema_name = EXCLUDED.schema_name, lesson_id = EXCLUDED.lesson_id,
              state = 'waiting', attempts = 0, last_error = NULL, not_before = now()
        WHERE public.bunny_video_cleanup.state = 'kept'`,
      [it.videoId, it.schema, it.lessonId, it.reason],
    );
  }
}
