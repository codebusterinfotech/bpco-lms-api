// src/common/media-url.ts
//
// SEC61: lesson files (and course covers) stored in Bunny are served straight from its CDN
// pull zone with a signed link that runs out (DEC-76), so no file passes through the API.
// Without the CDN settings (a laptop without Bunny) the checked /media/ route serves them.
// Setup and Bunny rules: docs/design/SEC61-bunny-signed-file-links.md.
import { createHash } from 'crypto';
import { requestContext } from './context/async-context';

const MEDIA_PREFIX = '/api/v1/media/';

/**
 * A real file key is plain path segments. Anything else (a leftover `%` from a
 * double-encoded `..`, a backslash, an empty segment, a trailing slash) could
 * resolve outside the workspace's folder (SEC37).
 */
export const SAFE_KEY = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

/** A link lasts at least this long; expiry is rounded up to the hour (DEC-76). */
const LINK_SECONDS = 2 * 3600;
const WINDOW_SECONDS = 3600;

/** The pull zone host and its token key, or null when the CDN is not set up. */
export function cdnSigning(): { host: string; tokenKey: string } | null {
  const host = (process.env.BUNNY_STORAGE_CDN_HOST ?? '').trim();
  const tokenKey = (process.env.BUNNY_STORAGE_TOKEN_KEY ?? '').trim();
  return host && tokenKey ? { host, tokenKey } : null;
}

/**
 * The storage key a stored address points at: `/api/v1/media/<key>`, an old
 * `https://….b-cdn.net/<key>` or a bare `t/…` key. Anything else (data: images,
 * /uploads, other sites) is not a stored file: null.
 */
export function mediaKeyOf(stored: string | null | undefined): string | null {
  if (!stored) return null;
  let key: string;
  if (stored.startsWith(MEDIA_PREFIX)) {
    key = stored.slice(MEDIA_PREFIX.length);
  } else if (/^https?:\/\//i.test(stored)) {
    try {
      const u = new URL(stored);
      if (!u.hostname.endsWith('.b-cdn.net')) return null;
      key = decodeURIComponent(u.pathname.slice(1));
    } catch {
      return null;
    }
  } else if (stored.startsWith('t/')) {
    key = stored;
  } else {
    return null;
  }
  key = key.split('?')[0];
  return SAFE_KEY.test(key) ? key : null;
}

/** Does this file sit in the current workspace's folder (`t/<workspace id>/…`)? */
export function ownedByCurrentWorkspace(key: string): boolean {
  const tenantId = requestContext.getStore()?.tenantId;
  const [root, owner] = key.split('/');
  return !!tenantId && root === 't' && owner === tenantId;
}

/** When a link made now runs out (unix seconds): 2 to 3 hours, the same for the whole hour. */
export function linkExpiry(nowMs = Date.now()): number {
  return Math.ceil((Math.floor(nowMs / 1000) + LINK_SECONDS) / WINDOW_SECONDS) * WINDOW_SECONDS;
}

/** Bunny token authentication: Base64URL(SHA-256(token key + path + expires)). */
export function signCdnLink(host: string, tokenKey: string, key: string, expires: number): string {
  const path = `/${key}`;
  const token = createHash('sha256')
    .update(tokenKey + path + expires)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `https://${host}${path}?token=${token}&expires=${expires}`;
}

/**
 * The address the browser gets for a stored file. A file of this workspace: a signed CDN
 * link when the CDN is set up, else the checked /media/ route. Another workspace's file is
 * never signed (SEC44: a key typed into a course must not unlock it); it keeps the /media/
 * address, which refuses it. Anything that is not a stored file is returned as it is.
 */
export function servedMediaUrl(stored: string | null | undefined, nowMs = Date.now()): string | null {
  if (!stored) return null;
  const key = mediaKeyOf(stored);
  if (!key) return stored;
  const cdn = cdnSigning();
  if (cdn && ownedByCurrentWorkspace(key)) return signCdnLink(cdn.host, cdn.tokenKey, key, linkExpiry(nowMs));
  return `${MEDIA_PREFIX}${key}`;
}
