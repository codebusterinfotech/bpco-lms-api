// src/modules/courses/media-length.ts
import { EntityManager } from 'typeorm';

/**
 * LF28: the real clip length (seconds) of video and audio lessons, read from the stored file
 * data, keyed by lesson id. Lessons of other types, or whose length is not known yet (still
 * processing), are not in the map. Runs inside the tenant schema.
 */
export async function mediaLengths(m: EntityManager, lessonIds: string[]): Promise<Map<string, number>> {
  if (!lessonIds.length) return new Map();
  const rows: { lesson_id: string; s: number }[] = await m.query(
    `SELECT lesson_id, duration_seconds AS s FROM lesson_video WHERE lesson_id = ANY($1) AND duration_seconds IS NOT NULL
     UNION ALL
     SELECT lesson_id, duration_seconds AS s FROM lesson_audio WHERE lesson_id = ANY($1) AND duration_seconds IS NOT NULL`,
    [lessonIds],
  );
  return new Map(rows.map((r) => [String(r.lesson_id), Number(r.s)]));
}
