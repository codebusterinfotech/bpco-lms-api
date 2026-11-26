// src/modules/courses/controllers/media-proxy.controller.ts
import { Controller, Get, NotFoundException, Req, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { extname } from 'path';
import { MEDIA_TYPES } from '../../../common/media-file-type';
import { SAFE_KEY, cdnSigning, ownedByCurrentWorkspace } from '../../../common/media-url';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';

/** The key from the request, or '' if it is badly encoded or not a plain key (SEC37). */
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
 * LF31: a lesson file is shown only inside the app's viewers. A browser says why it wants
 * the file; a tab ("open in new tab", a typed address) or an embed is refused.
 */
const OPENED_DIRECTLY = new Set(['document', 'iframe', 'frame', 'embed', 'object']);

/**
 * Lesson files and course covers from Bunny Storage (BP-1.10, GL-9), when the CDN is
 * not set up (a laptop without Bunny). With the CDN, files come from it with signed links
 * (SEC61, `common/media-url.ts`) and this route answers 404, so there is one way in only.
 *
 * Only for a signed-in member of the workspace that owns the file: files live
 * under `t/<workspace id>/…` and must match this workspace. Nothing else is
 * served, so a link typed into a course can never unlock a file (SEC44), and
 * certificates, signatures and logos (their own checked routes) never come here. Anything not
 * allowed answers 404, so nothing reveals whether a file exists.
 * Streams with the server-side key (never the whole file in memory, SEC61) and forwards
 * Range for seeking.
 */
@ApiExcludeController()
@Controller('media')
@UseGuards(JwtAuthGuard)
export class MediaProxyController {
  constructor(private readonly storage: BunnyStorageService) {}

  @Get('*')
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    const key = keyFromUrl(req.originalUrl);
    const dest = String(req.headers['sec-fetch-dest'] ?? '').toLowerCase();
    // OP141: this route has no course or enrolment check, so it never serves on production;
    // there files go out only as signed CDN links (SEC61), and the API will not start without them.
    const closed = process.env.NODE_ENV === 'production' || !this.storage.configured || cdnSigning();
    if (closed || OPENED_DIRECTLY.has(dest) || !key || !ownedByCurrentWorkspace(key)) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
    }
    const upstream = await this.storage.fetchObject(key, req.headers['range']);
    res.status(upstream.status);
    for (const h of ['content-length', 'accept-ranges', 'content-range', 'cache-control', 'etag', 'last-modified']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    // SEC52: this answers on the workspace's own address, so a stored file must never
    // open as a page. The type comes from our own list, never from storage; anything
    // else is a download, and the sandbox stops script even if a browser renders it.
    const type = MEDIA_TYPES[extname(key).toLowerCase()];
    res.setHeader('content-type', type ?? 'application/octet-stream');
    if (!type) res.setHeader('content-disposition', 'attachment');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "sandbox; default-src 'none'");
    // Members-only content: browsers may cache it, shared caches may not.
    res.setHeader('cache-control', 'private, max-age=3600');
    if (!upstream.body) {
      res.end();
      return;
    }
    try {
      await pipeline(Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>), res);
    } catch {
      // The browser went away mid-file (seeking, leaving the lesson): nothing to answer.
      res.destroy();
    }
  }
}
