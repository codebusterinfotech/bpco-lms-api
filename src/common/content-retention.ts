// src/common/content-retention.ts
//
// OP79 (DEC-182): what is removed from Bunny, and when.
//  - Deleted content (a course, module or lesson): kept for the workspace's retention days
//    (tenant_settings.bunny_video_delete_after_days, default 30), then all its videos and
//    files are removed. Database rows stay until the workspace is purged (Phase 2: a later
//    removal of old rows).
//  - Replaced or removed content (an old video, PDF or audio after a replace, a removed
//    gallery image, a picture no longer in a text lesson's saved text): removed after
//    REPLACED_KEEP_DAYS.
//  - An upload that never finished is not content: removed after ABANDONED_UPLOAD_HOURS.
// Anything deleted, replaced or removed stops counting towards storage at once, and a file
// still used by any live lesson or course is never removed.

/** Replaced or removed content stays this many days before it is removed from Bunny. */
export const REPLACED_KEEP_DAYS = 7;

/** An upload never finished (LF73) is removed after this many hours. */
export const ABANDONED_UPLOAD_HOURS = 24;
