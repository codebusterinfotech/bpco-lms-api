// src/common/storage-file-cleanup-queue.ts
import { EntityManager } from 'typeorm';
import { mediaKeyOf } from './media-url';

export type FileCleanupReason = 'replaced' | 'removed' | 'unused_picture' | 'lesson_deleted';

/**
 * OP79: hands Bunny Storage files (PDF, audio, gallery and text pictures) to the clean-up
 * queue (public.storage_file_cleanup); StorageFileCleanupService removes them once due,
 * after checking again that no live lesson or course uses them. Run inside the workspace's
 * transaction: the workspace comes from current_schema(). Addresses that are not one of
 * our stored files (data: images, other sites) are skipped. A file already queued is left
 * as it is, except one the safety check `kept` earlier: it waits again.
 */
export async function queueFileCleanup(
  m: EntityManager,
  items: Array<{ stored: string | null | undefined; lessonId: string | null; reason: FileCleanupReason; afterDays: number }>,
): Promise<number> {
  let queued = 0;
  for (const it of items) {
    const key = mediaKeyOf(it.stored);
    if (!key) continue;
    await m.query(
      `INSERT INTO public.storage_file_cleanup (storage_key, schema_name, lesson_id, reason, not_before)
       VALUES ($1, current_schema(), $2, $3, now() + make_interval(days => $4))
       ON CONFLICT (storage_key) DO UPDATE
          SET reason = EXCLUDED.reason, schema_name = EXCLUDED.schema_name, lesson_id = EXCLUDED.lesson_id,
              state = 'waiting', attempts = 0, last_error = NULL, not_before = EXCLUDED.not_before
        WHERE public.storage_file_cleanup.state = 'kept'`,
      [key, it.lessonId, it.reason, it.afterDays],
    );
    queued++;
  }
  return queued;
}
