// src/modules/courses/controllers/media-proxy.controller.ts
import { Controller, Get, NotFoundException, Req, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { getContext } from '../../../common/context/async-context';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';

/** Never served here: they have their own checked routes (BP-1.10). */
const NOT_MEDIA_PREFIXES = ['certificates/', 'branding/'];

/**
 * A real file key is plain path segments. Anything else (a leftover `%` from a
 * double-encoded `..`, a backslash, an empty segment, a trailing slash) could
 * resolve outside the workspace's folder at the storage server (SEC37).
 */
const SAFE_KEY = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

/** The key from the request, or '' if it is badly encoded or not a plain key. */
function keyFromUrl(originalUrl: string): string {
  const marker = '/media/';
  const idx = originalUrl.indexOf(marker);
  if (idx < 0) return '';
  try {
    const key = decodeURIComponent(originalUrl.slice(idx + marker.length).split('?')[0]);
    return SAFE_KEY.test(key) ? key : '';
  } catch {
    return '';
  }
}

/**
 * Where a workspace's lessons and courses keep file links (full URLs:
 * /api/v1/media/<key>, an old CDN URL ending in /<key>, or /uploads/<key>).
 */
const MEDIA_COLUMNS: Array<[table: string, column: string]> = [
  ['lesson_audio', 'storage_key'],
  ['lesson_audio', 'thumbnail_url'],
  ['lesson_pdf', 'storage_key'],
  ['lesson_pdf', 'thumbnail_url'],
  ['lesson_gallery_images', 'storage_key'],
  ['lesson_video', 'video_provider_ref'],
  ['lesson_video', 'thumbnail_url'],
  ['courses', 'cover_image_url'],
  ['courses', 'thumbnail_url'],
];

/**
 * Lesson files and course covers from Bunny Storage (BP-1.10, GL-9).
 *
 * Only for a signed-in member of the workspace that owns the file:
 * - new files live under `t/<workspace id>/…` and must match this workspace;
 * - older files (no prefix) must be referred to by this workspace's lessons or
 *   courses.
 * Certificates, signatures and logos are never served here. Anything not
 * allowed answers 404, so nothing reveals whether a file exists.
 * Streams with the server-side key and forwards Range for seeking.
 */
@ApiExcludeController()
@Controller('media')
@UseGuards(JwtAuthGuard)
export class MediaProxyController {
  constructor(
    private readonly storage: BunnyStorageService,
    private readonly tenantDb: TenantDataSourceService,
  ) {}

  @Get('*')
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    const key = keyFromUrl(req.originalUrl);
    if (!this.storage.configured || !key || !(await this.ownedHere(key))) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    }
    const upstream = await this.storage.fetchObject(key, req.headers['range']);
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'accept-ranges', 'content-range', 'cache-control', 'etag', 'last-modified']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    // Members-only content: browsers may cache it, shared caches may not.
    res.setHeader('cache-control', 'private, max-age=3600');
    if (!upstream.body) {
      res.end();
      return;
    }
    res.end(Buffer.from(await upstream.arrayBuffer()));
  }

  /** Does this file belong to the current workspace? */
  private async ownedHere(key: string): Promise<boolean> {
    if (NOT_MEDIA_PREFIXES.some((p) => key.startsWith(p))) return false;
    const tenantId = getContext().tenantId;
    if (!tenantId) return false;
    if (key.startsWith('t/')) return key.split('/')[1] === tenantId;

    // Older file without the workspace prefix: must be linked from this workspace.
    const tail = `/${key}`;
    const sql = MEDIA_COLUMNS.map(
      ([t, c]) => `SELECT 1 FROM ${t} WHERE ${c} IS NOT NULL AND right(${c}, length($1)) = $1`,
    ).join(' UNION ALL ');
    const rows: unknown[] = await this.tenantDb.runInTenant((m) => m.query(`${sql} LIMIT 1`, [tail]));
    return rows.length > 0;
  }
}
