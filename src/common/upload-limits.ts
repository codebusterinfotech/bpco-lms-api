// src/common/upload-limits.ts
import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { memoryStorage } from 'multer';

/**
 * BACKUP numbers for every upload size cap. LF83: the live limits are in
 * `public.system_config` (keys in UPLOAD_LIMIT_KEYS), read by UploadLimitsService;
 * these apply only when a key is missing or invalid.
 *
 * Enforcement paths, all using the live limit:
 *  - multipart uploads (video/audio/pdf/gallery/logo/signature): LimitedUpload()
 *    builds multer per request, which aborts the stream at the limit;
 *  - inline data-URL images (course cover/thumbnail, audio thumbnail): they
 *    arrive in a JSON body and never touch multer, so they are checked with
 *    `assertDataUrlWithin()` in the service that persists them (the 12 MB JSON
 *    body limit is the ceiling for these);
 *  - direct video uploads to Bunny (LF72): the ticket and finalize check the
 *    declared size and type; VideoSizeService checks Bunny's real size.
 *
 * The admin app reads the live limits from GET /admin/upload-limits and keeps a
 * copy of these backups. The client check is a courtesy; the server enforces.
 */
export const UPLOAD_LIMITS = {
  /** Video lesson source file (2 GB, user 2026-11-11, LF83). */
  video: 2 * 1024 * 1024 * 1024,
  /** Audio lesson source file (mp3/m4a). */
  audio: 100 * 1024 * 1024,
  /** PDF lesson document. */
  pdf: 50 * 1024 * 1024,
  /** One image in a gallery lesson (the cap is per file, not per batch). */
  galleryImage: 10 * 1024 * 1024,
  /** Course cover / square thumbnail — sent inline as a data URL. */
  courseImage: 5 * 1024 * 1024,
  /** Audio lesson poster image — sent inline as a data URL. */
  lessonThumbnail: 5 * 1024 * 1024,
  /** Tenant branding logo (PNG or SVG). */
  tenantLogo: 2 * 1024 * 1024,
  /** Certificate signatory signature PNG. */
  signature: 500 * 1024,
  /** Serialized HTML of a text lesson (not a file, but capped the same way). */
  lessonTextHtml: 5 * 1024 * 1024,
} as const;

/** Images accepted in a single gallery-lesson upload request. */
export const MAX_GALLERY_UPLOAD = 20;

export type UploadKind = keyof typeof UPLOAD_LIMITS;

/**
 * LF83: the live limits are in `public.system_config` under these keys; the
 * numbers above are only the backup used when a key is missing or invalid.
 */
export const UPLOAD_LIMIT_KEYS: Record<UploadKind, string> = {
  video: 'file_size_limit.video_bytes',
  audio: 'file_size_limit.audio_bytes',
  pdf: 'file_size_limit.pdf_bytes',
  galleryImage: 'file_size_limit.gallery_image_bytes',
  courseImage: 'file_size_limit.course_image_bytes',
  lessonThumbnail: 'file_size_limit.lesson_thumbnail_bytes',
  tenantLogo: 'file_size_limit.tenant_logo_bytes',
  signature: 'file_size_limit.signature_bytes',
  lessonTextHtml: 'file_size_limit.lesson_text_bytes',
};

/** LF83: `system_config` key for the images accepted in one gallery upload. */
export const GALLERY_FILES_KEY = 'upload_limit.gallery_files_per_upload';

/** Human-readable size for error copy: 524288 → "512 KB", 5242880 → "5 MB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${round(bytes / 1024 ** 3)} GB`;
  if (bytes >= 1024 * 1024) return `${round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

function round(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

/**
 * What a route's multer config stashed on the request, so the global exception
 * filter can turn multer's opaque `LIMIT_FILE_SIZE` into copy that names the
 * actual limit ("This video is over the 500 MB limit.").
 */
export interface UploadLimitContext {
  maxBytes: number;
  /** Sentence-initial subject, e.g. 'This video', 'Each gallery image'. */
  label: string;
  maxFiles?: number;
}

export function uploadLimitOf(req: unknown): UploadLimitContext | undefined {
  return (req as { uploadLimit?: UploadLimitContext })?.uploadLimit;
}

/**
 * Build the multer options for an upload route: a memory-stored, size-capped,
 * MIME-filtered single or multi file upload.
 *
 * The `fileFilter` does double duty — it rejects the wrong content type with a
 * clear 400 (`unsupported_file_type`) instead of silently dropping the file
 * (which would otherwise surface as a misleading "no file provided"), and it
 * records the limit on the request for the exception filter. multer runs the
 * filter before it enforces `limits.fileSize`, so the context is always set by
 * the time a too-large upload aborts.
 */
export function uploadOptions(opts: {
  maxBytes: number;
  label: string;
  accept: (mimetype: string) => boolean;
  typeMessage: string;
  maxFiles?: number;
}) {
  const { maxBytes, label, accept, typeMessage, maxFiles } = opts;
  return {
    storage: memoryStorage(),
    limits: { fileSize: maxBytes, ...(maxFiles ? { files: maxFiles } : {}) },
    fileFilter: (
      req: Request,
      file: { mimetype: string },
      cb: (e: Error | null, ok: boolean) => void,
    ) => {
      (req as Request & { uploadLimit?: UploadLimitContext }).uploadLimit = {
        maxBytes,
        label,
        maxFiles,
      };
      return accept(file.mimetype)
        ? cb(null, true)
        : cb(
            new BadRequestException({
              error: { code: 'unsupported_file_type', message: typeMessage },
            }),
            false,
          );
    },
  };
}

/**
 * Enforce a size cap on an inline image sent as a `data:` URL.
 *
 * These bypass multer entirely (they ride in a JSON body), so without this they
 * would be bounded only by the global 12 MB body limit and land base64 blobs in
 * tenant tables. Values that aren't data URLs — storage keys, absolute CDN URLs,
 * `null` to clear — pass straight through.
 *
 * The cap is compared against the *decoded* byte length so it means the same
 * thing as the client's `file.size` check (base64 inflates by ~4/3).
 */
export function assertDataUrlWithin(
  value: string | null | undefined,
  maxBytes: number,
  label: string,
): void {
  if (typeof value !== 'string' || !value.startsWith('data:')) return;

  const comma = value.indexOf(',');
  const header = comma === -1 ? '' : value.slice(5, comma);
  if (comma === -1 || !/;base64$/i.test(header)) {
    throw badUpload(
      'invalid_data_url',
      `${label} could not be read. Please re-select the image.`,
    );
  }
  if (!/^image\//i.test(header)) {
    throw badUpload('unsupported_file_type', `${label} must be an image.`);
  }

  const decoded = decodedBase64Length(value.slice(comma + 1));
  if (decoded > maxBytes) {
    throw badUpload('file_too_large', tooLargeMessage(decoded, maxBytes, label));
  }
}

/**
 * Standard "too large" copy.
 *
 * Rounding can make the actual size and the cap render identically (5 MB + 1
 * byte is still "5 MB"), which would read as a self-contradiction — so drop the
 * measured size and say "just over" when the two collide.
 */
export function tooLargeMessage(bytes: number, maxBytes: number, label: string): string {
  const max = formatBytes(maxBytes);
  const actual = formatBytes(bytes);
  return actual === max
    ? `${label} is just over the ${max} limit. Please choose a smaller file.`
    : `${label} is ${actual} — over the ${max} limit. Please choose a smaller file.`;
}

/** Byte length a base64 payload decodes to, without allocating a Buffer for it. */
function decodedBase64Length(b64: string): number {
  const len = b64.length;
  if (len === 0) return 0;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((len * 3) / 4) - padding;
}

function badUpload(code: string, message: string): BadRequestException {
  return new BadRequestException({ error: { code, message } });
}
