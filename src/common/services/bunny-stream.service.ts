// src/common/services/bunny-stream.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';

export interface TusTicket {
  library_id: string;
  video_id: string;
  signature: string;
  expiration: number; // unix seconds
  endpoint: string; // Bunny TUS endpoint
  collection_id: string | null;
}

/**
 * Bunny Stream client for direct (browser → Bunny) video uploads.
 *
 * The browser can't hold the Stream API key, so the flow is:
 *   1) backend creates the video (POST library/{id}/videos) and signs a TUS ticket
 *   2) browser uploads bytes straight to Bunny via TUS using that signature
 *   3) Bunny transcodes; we play back HLS / the iframe embed
 */
@Injectable()
export class BunnyStreamService {
  private readonly logger = new Logger(BunnyStreamService.name);
  private readonly libraryId: string;
  private readonly apiKey: string;
  private readonly cdnHostname: string;
  private readonly tokenKey: string;

  constructor(config: ConfigService) {
    this.libraryId = config.get<string>('BUNNY_STREAM_LIBRARY_ID') ?? '';
    this.apiKey = config.get<string>('BUNNY_STREAM_API_KEY') ?? '';
    this.cdnHostname = config.get<string>('BUNNY_STREAM_CDN_HOSTNAME') ?? '';
    this.tokenKey = config.get<string>('BUNNY_TOKEN_AUTH_KEY') ?? '';
  }

  get configured(): boolean {
    return !!(this.libraryId && this.apiKey);
  }

  /** Create a video object in the library and return its GUID. */
  async createVideo(title: string): Promise<string> {
    const res = await fetch(`https://video.bunnycdn.com/library/${this.libraryId}/videos`, {
      method: 'POST',
      headers: {
        AccessKey: this.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      this.logger.error(`Bunny Stream createVideo failed (${res.status}): ${body}`);
      throw new Error(`Bunny Stream createVideo failed with status ${res.status}`);
    }
    const json = (await res.json()) as { guid: string };
    return json.guid;
  }

  /**
   * Permanently delete a video from the library.
   *
   * @returns true when the asset is gone — including a 404, which means it was
   *   already deleted and the caller's bookkeeping is simply behind. Returns
   *   false on any other failure so a retention run can leave the record
   *   untouched and retry on its next pass rather than losing the reference.
   */
  async deleteVideo(videoId: string): Promise<boolean> {
    return (await this.deleteVideoResult(videoId)).ok;
  }

  /** Same as deleteVideo, with Bunny's reason when it fails (LF73: saved in the clean-up queue). */
  async deleteVideoResult(videoId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.configured) return { ok: false, error: 'Bunny Stream is not set up on this server' };
    if (!videoId) return { ok: false, error: 'No video ID' };
    try {
      const res = await fetch(
        `https://video.bunnycdn.com/library/${this.libraryId}/videos/${encodeURIComponent(videoId)}`,
        { method: 'DELETE', headers: { AccessKey: this.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) },
      );
      if (res.ok || res.status === 404) {
        this.logger.log(
          `Bunny Stream deleteVideo ${videoId}: ${res.status === 404 ? 'already gone' : 'deleted'}`,
        );
        return { ok: true };
      }
      const body = (await res.text().catch(() => '')).slice(0, 300);
      this.logger.error(`Bunny Stream deleteVideo ${videoId} failed (${res.status}): ${body}`);
      return { ok: false, error: `Bunny answered ${res.status}${body ? `: ${body}` : ''}` };
    } catch (err) {
      this.logger.error(`Bunny Stream deleteVideo ${videoId} failed: ${(err as Error).message}`);
      return { ok: false, error: (err as Error).message };
    }
  }

  /** Sign a TUS upload ticket for a video that expires in `ttlSeconds`. */
  async createTusTicket(title: string, ttlSeconds = 3600): Promise<TusTicket> {
    const videoId = await this.createVideo(title);
    const expiration = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = createHash('sha256')
      .update(this.libraryId + this.apiKey + expiration + videoId)
      .digest('hex');
    return {
      library_id: this.libraryId,
      video_id: videoId,
      signature,
      expiration,
      endpoint: 'https://video.bunnycdn.com/tusupload',
      collection_id: null,
    };
  }

  /** Fetch a video's transcode status + progress + length in seconds (0 until known) from Bunny. */
  async getStatus(videoId: string): Promise<{ status: number; encodeProgress: number; length: number }> {
    const res = await fetch(
      `https://video.bunnycdn.com/library/${this.libraryId}/videos/${videoId}`,
      { headers: { AccessKey: this.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) {
      throw new Error(`Bunny Stream getStatus failed with status ${res.status}`);
    }
    const j = (await res.json()) as { status: number; encodeProgress: number; length?: number };
    return { status: j.status ?? 0, encodeProgress: j.encodeProgress ?? 0, length: j.length ?? 0 };
  }

  /**
   * The video's real sizes (SEC62, DEC-79): `original` = the file the admin uploaded,
   * from Bunny's per-video storage breakdown (0 until Bunny has measured it, or when the
   * library keeps no originals); `total` = everything Bunny stores for it (all encoded
   * copies too); `ready` = encoding finished.
   */
  async videoSizes(videoId: string): Promise<{ original: number; total: number; ready: boolean }> {
    const headers = { AccessKey: this.apiKey, Accept: 'application/json' };
    const base = `https://video.bunnycdn.com/library/${this.libraryId}/videos/${encodeURIComponent(videoId)}`;
    const [video, storage] = await Promise.all([
      fetch(base, { headers, signal: AbortSignal.timeout(5000) }),
      fetch(`${base}/storage`, { headers, signal: AbortSignal.timeout(5000) }),
    ]);
    if (!video.ok) throw new Error(`Bunny Stream video lookup failed with status ${video.status}`);
    // SEC87: a failed storage lookup is not "no original file". Read as 0, it let the declared size
    // be confirmed for good; thrown, the size is asked again on the next run, like a failed video lookup.
    if (storage.status >= 500 || storage.status === 429) {
      throw new Error(`Bunny Stream storage lookup failed with status ${storage.status}`);
    }
    const v = (await video.json()) as { status?: number; storageSize?: number };
    const s = storage.ok ? ((await storage.json()) as { data?: { originals?: number } | null }) : null;
    return {
      original: Number(s?.data?.originals) || 0,
      total: Number(v.storageSize) || 0,
      ready: (v.status ?? 0) >= 4 && v.status !== 5 && v.status !== 6,
    };
  }

  /** Canonical (unsigned) iframe embed URL — stored as the video ref. */
  embedUrl(videoId: string): string {
    return `https://iframe.mediadelivery.net/embed/${this.libraryId}/${videoId}`;
  }

  /** Extract the video GUID from a stored embed URL (strips any query string). */
  videoIdFromUrl(url: string): string {
    return (url.split('?')[0].split('/').filter(Boolean).pop() ?? '').trim();
  }

  /**
   * Signed embed URL for playback. When the library has Token Authentication on,
   * the player 403s without it. Signed fresh at read-time so it never expires in
   * storage. token = SHA256(tokenKey + videoId + expires).
   */
  signedEmbedUrl(videoId: string, ttlSeconds = 43200): string {
    const base = this.embedUrl(videoId);
    if (!this.tokenKey) {
      // SEC84: never a permanent unsigned link on production (startup already requires the key).
      if (process.env.NODE_ENV === 'production') throw new Error('BUNNY_TOKEN_AUTH_KEY is not set: video links cannot be signed.');
      return base;
    }
    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const token = createHash('sha256')
      .update(this.tokenKey + videoId + expires)
      .digest('hex');
    return `${base}?token=${token}&expires=${expires}`;
  }

  /** Direct HLS playlist (needs an HLS player); available once the CDN host is set. */
  hlsUrl(videoId: string): string | null {
    return this.cdnHostname ? `https://${this.cdnHostname}/${videoId}/playlist.m3u8` : null;
  }
}
