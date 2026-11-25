// src/common/services/bunny-storage.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface StoredObject {
  /** Path within the storage zone, e.g. "videos/uuid.mp4" — persisted as storage_key. */
  key: string;
  /** Publicly reachable URL (Bunny CDN pull-zone), served to the learner/admin. */
  url: string;
}

/**
 * Bunny Storage client for lesson media (video / audio / pdf / gallery images).
 *
 * Uploads go to the Storage Zone over HTTP (PUT https://{host}/{zone}/{key} with
 * the AccessKey header) and are served from the linked CDN pull zone
 * (https://{cdnHost}/{key}). When credentials are absent the service reports
 * `configured = false` so callers can fall back to the local /uploads pipeline.
 */
@Injectable()
export class BunnyStorageService {
  private readonly logger = new Logger(BunnyStorageService.name);
  private readonly zone: string;
  private readonly key: string;
  private readonly host: string;
  private readonly cdnHost: string;

  constructor(config: ConfigService) {
    this.zone = config.get<string>('BUNNY_STORAGE_ZONE') ?? '';
    this.key = config.get<string>('BUNNY_STORAGE_KEY') ?? '';
    this.host = config.get<string>('BUNNY_STORAGE_HOST') || 'storage.bunnycdn.com';
    this.cdnHost = config.get<string>('BUNNY_STORAGE_CDN_HOST') ?? '';
  }

  /** Uploads need only a zone + access key (serving goes through our proxy). */
  get configured(): boolean {
    return !!(this.zone && this.key);
  }

  /**
   * Public URL for a stored object. Served through our media proxy
   * (/api/v1/media/*) which streams from the storage zone — this works without a
   * Bunny Pull Zone. If a CDN pull-zone host is configured, uses it directly.
   */
  publicUrl(key: string): string {
    const clean = key.replace(/^\/+/, '');
    // Saved with the content as the checked /media/ route (BP-1.10, Q1 a). On reading it is
    // turned into a signed CDN link when the CDN is set up (SEC61, common/media-url.ts).
    return `/api/v1/media/${clean}`;
  }

  /** Fetch a stored object (optionally a Range) for streaming through the proxy. */
  fetchObject(key: string, range?: string): Promise<Response> {
    const headers: Record<string, string> = { AccessKey: this.key };
    if (range) headers['Range'] = range;
    // Encode each segment: fetch() would otherwise resolve `..` or `%2e%2e` and leave the
    // caller's folder, with the zone's access key on the request (SEC37).
    const segments = key.replace(/^\/+/, '').split('/');
    if (segments.some((s) => !s || s === '.' || s === '..')) {
      throw new Error('Unsafe storage key.');
    }
    return fetch(`https://${this.host}/${this.zone}/${segments.map(encodeURIComponent).join('/')}`, { headers });
  }

  /** Upload a buffer to `key` within the storage zone; returns its CDN URL. */
  async upload(key: string, data: Buffer, contentType: string): Promise<StoredObject> {
    if (!this.configured) {
      throw new Error('Bunny Storage is not configured.');
    }
    const cleanKey = key.replace(/^\/+/, '');
    const endpoint = `https://${this.host}/${this.zone}/${cleanKey}`;
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        AccessKey: this.key,
        'Content-Type': contentType || 'application/octet-stream',
      },
      // Bunny wants the raw bytes; a Uint8Array view is an acceptable BodyInit.
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      this.logger.error(`Bunny upload failed (${res.status}) for ${cleanKey}: ${body}`);
      throw new Error(`Bunny Storage upload failed with status ${res.status}`);
    }
    return { key: cleanKey, url: this.publicUrl(cleanKey) };
  }

  /**
   * Deletes a whole folder (Bunny deletes recursively when the path ends in "/").
   * Returns false when Bunny refused, so a purge can retry later. A missing folder is fine.
   */
  removeFolder(prefix: string): Promise<boolean> {
    return this.removeChecked(`${prefix.replace(/^\/+|\/+$/g, '')}/`);
  }

  /** Delete one object (or a folder, with a trailing "/"); false when Bunny refused. A missing object is fine. */
  async removeChecked(key: string): Promise<boolean> {
    return (await this.removeResult(key)).ok;
  }

  /** Same as removeChecked, with Bunny's reason when it fails (OP31: logged, and saved by the clean-up queue). */
  async removeResult(key: string): Promise<{ ok: boolean; error?: string }> {
    const clean = key.replace(/^\/+/, '');
    if (!this.configured || !clean || clean === '/') return { ok: true };
    try {
      const res = await fetch(`https://${this.host}/${this.zone}/${clean}`, {
        method: 'DELETE',
        headers: { AccessKey: this.key },
      });
      if (res.ok || res.status === 404) return { ok: true };
      const body = (await res.text().catch(() => '')).slice(0, 300);
      const error = `Bunny answered ${res.status}${body ? `: ${body}` : ''}`;
      this.logger.warn(`Bunny delete refused for ${clean}: ${error}`);
      return { ok: false, error };
    } catch (err) {
      this.logger.warn(`Bunny delete failed for ${clean}: ${(err as Error).message}`);
      return { ok: false, error: (err as Error).message };
    }
  }

  /** Best-effort delete; never throws (media cleanup must not break the request). */
  async remove(key: string): Promise<void> {
    if (!this.configured || !key) return;
    const cleanKey = key.replace(/^\/+/, '');
    try {
      await fetch(`https://${this.host}/${this.zone}/${cleanKey}`, {
        method: 'DELETE',
        headers: { AccessKey: this.key },
      });
    } catch (err) {
      this.logger.warn(`Bunny delete failed for ${cleanKey}: ${(err as Error).message}`);
    }
  }
}
