// src/modules/courses/controllers/media-proxy.controller.ts
import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';

/**
 * Public streaming proxy for Bunny Storage objects (audio / pdf / gallery).
 * Streams from the storage zone using the server-side AccessKey, so media is
 * reachable without a Bunny Pull Zone. Forwards Range for seeking.
 *
 * Note: unauthenticated + keyed by an unguessable UUID path (dev-grade). For
 * production, prefer a real Pull Zone (optionally with token auth).
 */
@ApiExcludeController()
@Controller('media')
export class MediaProxyController {
  constructor(private readonly storage: BunnyStorageService) {}

  @Get('*')
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    const marker = '/media/';
    const idx = req.originalUrl.indexOf(marker);
    const key = idx >= 0 ? decodeURIComponent(req.originalUrl.slice(idx + marker.length).split('?')[0]) : '';
    if (!this.storage.configured || !key) {
      res.status(404).end();
      return;
    }
    const upstream = await this.storage.fetchObject(key, req.headers['range']);
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'accept-ranges', 'content-range', 'cache-control', 'etag', 'last-modified']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!upstream.body) {
      res.end();
      return;
    }
    res.end(Buffer.from(await upstream.arrayBuffer()));
  }
}
