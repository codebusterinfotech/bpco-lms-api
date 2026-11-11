// src/modules/workspace/upload-limits.service.ts
import { Injectable, Logger } from '@nestjs/common';
import {
  GALLERY_FILES_KEY,
  MAX_GALLERY_UPLOAD,
  UPLOAD_LIMIT_KEYS,
  UPLOAD_LIMITS,
  UploadKind,
} from '../../common/upload-limits';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

/** How long the limits are kept in memory; a change on the server applies within this time. */
const CACHE_MS = 60_000;

/** What the admin app reads (GET /admin/upload-limits). */
export interface UploadLimitsDto {
  video_bytes: number;
  audio_bytes: number;
  pdf_bytes: number;
  gallery_image_bytes: number;
  gallery_files_per_upload: number;
  course_image_bytes: number;
  lesson_thumbnail_bytes: number;
  tenant_logo_bytes: number;
  signature_bytes: number;
  lesson_text_bytes: number;
}

/**
 * LF83: every upload limit is read from `public.system_config` (one place for the
 * whole platform, changed by an SQL update on the server, no deploy). The numbers in
 * `common/upload-limits.ts` are only the backup when a key is missing or not a
 * positive whole number; that is logged so a typo is noticed.
 */
@Injectable()
export class UploadLimitsService {
  private readonly logger = new Logger(UploadLimitsService.name);
  private cache: { at: number; values: Map<string, unknown> } | null = null;

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async bytes(kind: UploadKind): Promise<number> {
    return this.read(UPLOAD_LIMIT_KEYS[kind], UPLOAD_LIMITS[kind]);
  }

  /** Images accepted in one gallery upload. */
  async galleryFiles(): Promise<number> {
    return this.read(GALLERY_FILES_KEY, MAX_GALLERY_UPLOAD);
  }

  async all(): Promise<UploadLimitsDto> {
    return {
      video_bytes: await this.bytes('video'),
      audio_bytes: await this.bytes('audio'),
      pdf_bytes: await this.bytes('pdf'),
      gallery_image_bytes: await this.bytes('galleryImage'),
      gallery_files_per_upload: await this.galleryFiles(),
      course_image_bytes: await this.bytes('courseImage'),
      lesson_thumbnail_bytes: await this.bytes('lessonThumbnail'),
      tenant_logo_bytes: await this.bytes('tenantLogo'),
      signature_bytes: await this.bytes('signature'),
      lesson_text_bytes: await this.bytes('lessonTextHtml'),
    };
  }

  /** Drops the cached values, so the next read goes to the database. */
  forget(): void {
    this.cache = null;
  }

  private async read(key: string, backup: number): Promise<number> {
    const raw = (await this.values()).get(key);
    const n = Number(raw);
    if (raw !== undefined && Number.isSafeInteger(n) && n > 0) return n;
    this.logger.warn(`Upload limit ${key} is ${raw === undefined ? 'missing' : `not valid (${JSON.stringify(raw)})`} in system_config; using ${backup}`);
    return backup;
  }

  private async values(): Promise<Map<string, unknown>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.values;
    try {
      const rows: Array<{ key: string; value: unknown }> = await this.tenantDb.runInSchema('public', (m) =>
        m.query(`SELECT key, value FROM public.system_config WHERE key LIKE 'file_size_limit.%' OR key LIKE 'upload_limit.%'`),
      );
      this.cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.value])) };
      return this.cache.values;
    } catch (err) {
      // Not cached: the next upload tries the database again.
      this.logger.error(`Reading upload limits failed, using the backup numbers: ${(err as Error)?.message ?? err}`);
      return new Map();
    }
  }
}
