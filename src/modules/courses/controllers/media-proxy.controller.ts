// src/modules/courses/controllers/media-proxy.controller.ts
import { Controller, Get, NotFoundException, Req, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { getContext } from '../../../common/context/async-context';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { extname } from 'path';
import { MEDIA_TYPES } from '../../../common/media-file-type';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';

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
 * Lesson files and course covers from Bunny Storage (BP-1.10, GL-9).
 *
 * Only for a signed-in member of the workspace that owns the file: files live
 * under `t/<workspace id>/…` and must match this workspace. Nothing else is
 * served, so a link typed into a course can never unlock a file (SEC44), and
 * certificates, signatures and logos (their own checked routes) never come here. Anything not
 * allowed answers 404, so nothing reveals whether a file exists.
 * Streams with the server-side key and forwards Range for seeking.
 */
@ApiExcludeController()
@Controller('media')
@UseGuards(JwtAuthGuard)
export class MediaProxyController {
  constructor(private readonly storage: BunnyStorageService) {}

  @Get('*')
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    const key = keyFromUrl(req.originalUrl);
    if (!this.storage.configured || !key || !this.ownedHere(key)) {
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
    res.end(Buffer.from(await upstream.arrayBuffer()));
  }

  /** Does this file belong to the current workspace? */
  private ownedHere(key: string): boolean {
    const tenantId = getContext().tenantId;
    return !!tenantId && key.startsWith('t/') && key.split('/')[1] === tenantId;
  }
}
