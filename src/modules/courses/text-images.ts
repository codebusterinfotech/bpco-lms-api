// src/modules/courses/text-images.ts
//
// LF40: images inside text lessons. The text stores each image as the address its upload
// returned (a stable address); on open it is swapped for a link that works now (a fresh signed
// CDN link when the CDN is set up, SEC61). On save, an image is kept only when it is one of
// the lesson's own uploads, recognised by its storage key whatever form the address arrives in
// (the signed link the editor was given, /api/v1/media/<key>, an old b-cdn address, /uploads/<key>).
import { cdnSigning, mediaKeyOf, servedMediaUrl } from '../../common/media-url';

/** The storage key an image address points at, or null when it is not one of our stored files. */
export function textImageKey(src: string | null | undefined): string | null {
  if (!src) return null;
  if (src.startsWith('/uploads/')) return src.slice('/uploads/'.length).split('?')[0] || null;
  const key = mediaKeyOf(src);
  if (key) return key;
  const cdn = cdnSigning();
  if (cdn) {
    try {
      const u = new URL(src);
      if (u.hostname === cdn.host) return decodeURIComponent(u.pathname.slice(1)) || null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Escape an address for an HTML attribute (signed links carry "&"). */
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * Swap each stored image address in saved (cleaned) HTML for a link that works now.
 * `stored` is the lesson's stored addresses; anything else is left as it is.
 */
export function withServedImages(html: string, stored: readonly string[]): string {
  if (!stored.length || !html.includes('<img')) return html;
  const known = new Set(stored);
  return html.replace(/(<img\b[^>]*?\ssrc=")([^"]*)(")/g, (all, pre: string, src: string, post: string) => {
    const raw = src.replace(/&amp;/g, '&');
    return known.has(raw) ? `${pre}${attr(servedMediaUrl(raw) ?? raw)}${post}` : all;
  });
}
