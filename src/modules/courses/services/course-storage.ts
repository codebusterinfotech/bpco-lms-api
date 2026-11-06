// src/modules/courses/services/course-storage.ts
//
// LF22 (user 2026-11-06, 1a + 2b): one place that says what counts as a workspace's storage.
// Everything we store for a course counts, in every status (draft, published, unpublished, archived):
//   - lesson files (video, PDF, audio, gallery images), rolled up lesson -> module -> course
//   - text lesson content (lesson.storage_bytes = bytes of its HTML)
//   - the course full description, and cover / thumbnail / signatory images kept in our DB as data URLs
// Deleted lessons, modules and courses stop counting the moment they are deleted (2b).
import { EntityManager } from 'typeorm';

/** Bytes of a text lesson's HTML, as stored. */
export const textBytes = (html: string | null | undefined): number => Buffer.byteLength(html ?? '', 'utf8');

/** SQL for a course's own bytes (not in any lesson): description + data-URL cover and thumbnail. */
const COURSE_OWN_BYTES = `
  COALESCE(octet_length(c.full_description), 0)
  + CASE WHEN c.cover_image_url LIKE 'data:%' THEN octet_length(c.cover_image_url) ELSE 0 END
  + CASE WHEN c.thumbnail_url LIKE 'data:%' THEN octet_length(c.thumbnail_url) ELSE 0 END
  + CASE WHEN c.signatory_image_url_override LIKE 'data:%' THEN octet_length(c.signatory_image_url_override) ELSE 0 END`;

/** Sets courses.storage_bytes = its live modules + its own bytes. Call after any change that moves storage. */
export async function recomputeCourseStorage(m: EntityManager, courseId: string): Promise<void> {
  await m.query(
    `UPDATE courses c SET storage_bytes =
       (SELECT COALESCE(SUM(md.storage_bytes), 0) FROM modules md WHERE md.course_id = c.id AND md.deleted_at IS NULL)
       + ${COURSE_OWN_BYTES}
     WHERE c.id = $1`,
    [courseId],
  );
}

/** Workspace storage in bytes: all courses that are not deleted (run inside the tenant schema). */
export const WORKSPACE_STORAGE_SQL = `SELECT COALESCE(SUM(storage_bytes), 0)::bigint AS b FROM courses WHERE deleted_at IS NULL`;
