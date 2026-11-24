// src/modules/courses/services/course-storage.ts
//
// LF22 (user 2026-11-06, 1a + 2b): one place that says what counts as a workspace's storage.
// Everything we store for a course counts, in every status (draft, published, unpublished, archived):
//   - lesson files (video, PDF, audio, gallery images), rolled up lesson -> module -> course
//   - text lesson content (lesson.storage_bytes = bytes of its HTML)
//   - the course full description, and cover / thumbnail / signatory images kept in our DB as data URLs
// Deleted lessons, modules and courses stop counting the moment they are deleted (2b).
import { EntityManager } from 'typeorm';
import { ConflictException } from '@nestjs/common';
import type { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';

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

/**
 * LF35, SEC68: a restored course, module or lesson counts again, so it must fit in the free
 * storage (same rule as an upload). Without this on lesson and module restore, delete, upload
 * new files and restore went past the plan.
 */
export async function assertRoomToRestore(m: EntityManager, limits: WorkspaceLimitsService, bytes: number): Promise<void> {
  if (bytes <= 0) return;
  const max = (await limits.usage()).storage.maxBytes;
  if (max === null) return;
  const used = await limits.storageUsed(m);
  if (used + bytes <= max) return;
  const gb = (b: number) => Math.round((b / 1024 ** 3) * 10) / 10;
  throw new ConflictException({
    code: 'STORAGE_FULL',
    message: `Restoring needs ${gb(bytes)} GB, but only ${gb(Math.max(0, max - used))} GB is free. Free up space or upgrade the plan.`,
    details: { neededBytes: bytes, usedBytes: used, maxBytes: max },
  });
}
