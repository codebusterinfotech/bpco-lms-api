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

  constructor(config: ConfigService) {
    this.libraryId = config.get<string>('BUNNY_STREAM_LIBRARY_ID') ?? '';
    this.apiKey = config.get<string>('BUNNY_STREAM_API_KEY') ?? '';
    this.cdnHostname = config.get<string>('BUNNY_STREAM_CDN_HOSTNAME') ?? '';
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

  /** Fetch a video's transcode status + progress from Bunny. */
  async getStatus(videoId: string): Promise<{ status: number; encodeProgress: number }> {
    const res = await fetch(
      `https://video.bunnycdn.com/library/${this.libraryId}/videos/${videoId}`,
      { headers: { AccessKey: this.apiKey, Accept: 'application/json' } },
    );
    if (!res.ok) {
      throw new Error(`Bunny Stream getStatus failed with status ${res.status}`);
    }
    const j = (await res.json()) as { status: number; encodeProgress: number };
    return { status: j.status ?? 0, encodeProgress: j.encodeProgress ?? 0 };
  }

  /** Iframe embed URL — the simplest cross-browser playback surface. */
  embedUrl(videoId: string): string {
    return `https://iframe.mediadelivery.net/embed/${this.libraryId}/${videoId}`;
  }

  /** Direct HLS playlist (needs an HLS player); available once the CDN host is set. */
  hlsUrl(videoId: string): string | null {
    return this.cdnHostname ? `https://${this.cdnHostname}/${videoId}/playlist.m3u8` : null;
  }
}
