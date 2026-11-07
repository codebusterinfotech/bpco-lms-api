// src/common/services/tiptap-sanitizer.service.ts
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import sanitizeHtml from 'sanitize-html';

/**
 * Server-side sanitization of TipTap-authored HTML (scope §4, impl-notes §4).
 * Used for `lesson_text.content_html` and `courses.full_description`.
 *
 * Allowed tags/attrs are an explicit allowlist; everything else (script, iframe,
 * style, class, id, event handlers, data-*, inline CSS) is dropped. <img> is
 * restricted to the Bunny CDN host; anchors are forced to rel="noopener
 * noreferrer" target="_blank".
 */
@Injectable()
export class TipTapSanitizerService {
  private readonly config: sanitizeHtml.IOptions;

  constructor() {
    const cdnHost = process.env.BUNNY_CDN_HOSTNAME ?? '';
    // Colour value formats we accept for inline color/background-color styles.
    const colorValues = [
      /^#(?:[0-9a-fA-F]{3,4}){1,2}$/,
      /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/,
      /^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\)$/,
      /^[a-zA-Z]+$/, // named colours (red, blue, …)
    ];
    this.config = {
      allowedTags: [
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br',
        'ul', 'ol', 'li',
        'a', 'strong', 'em', 'u', 'span',
        'code', 'pre',
        'blockquote',
        'table', 'thead', 'tbody', 'tr', 'td', 'th',
        'img',
      ],
      allowedAttributes: {
        // Inline styles are gated further by allowedStyles below.
        '*': ['style'],
        a: ['href', 'target', 'rel'],
        img: ['src', 'alt', 'width', 'height'],
        td: ['colspan', 'rowspan'],
        th: ['colspan', 'rowspan'],
      },
      // Only these properties survive, and only with the value shapes below —
      // no url(), expressions, or arbitrary CSS (keeps text colour/size, blocks XSS).
      allowedStyles: {
        '*': {
          color: colorValues,
          'background-color': colorValues,
          'font-size': [/^\d+(?:\.\d+)?(?:px|em|rem|pt|%)$/],
          'text-align': [/^(?:left|right|center|justify)$/],
        },
      },
      allowedSchemes: ['http', 'https'],
      allowedSchemesByTag: { img: ['https'] },
      // Drop <img> whose src is not on the configured CDN host (or is malformed).
      exclusiveFilter: (frame) => {
        if (frame.tag !== 'img') return false;
        const src = frame.attribs.src ?? '';
        try {
          return new URL(src).hostname !== cdnHost;
        } catch {
          return true;
        }
      },
      // Force safe anchor attributes regardless of what the author supplied.
      // LF46: only a full http(s) address stays a link. "here", "google.com" or "/x" would open
      // a broken page for learners, so those become plain text (the words are kept).
      transformTags: {
        a: (_tag, attribs): sanitizeHtml.Tag => {
          if (/^https?:\/\/[^\s/]+/i.test(attribs.href ?? '')) {
            return { tagName: 'a', attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' } };
          }
          const keep: sanitizeHtml.Attributes = {};
          if (attribs.style) keep.style = attribs.style;
          return { tagName: 'span', attribs: keep };
        },
      },
    };
  }

  /**
   * Sanitize HTML, enforcing a byte ceiling first.
   * @param maxBytes serialized-HTML cap (50KB lesson_text, 20KB course description)
   * @param code error code to surface when the cap is exceeded
   */
  sanitize(
    input: string,
    maxBytes: number,
    code: 'content_too_large' | 'description_too_large',
    /**
     * LF40: decides each <img>. Returns the address to store, or null to drop the image.
     * Without it, images keep the default rule above.
     */
    imageSrc?: (src: string) => string | null,
  ): string {
    if (Buffer.byteLength(input, 'utf8') > maxBytes) {
      throw new UnprocessableEntityException({
        error: { code, message: `Content exceeds the ${maxBytes}-byte limit.` },
      });
    }
    if (!imageSrc) return sanitizeHtml(input, this.config);
    return sanitizeHtml(input, {
      ...this.config,
      // Stored addresses may be relative (/api/v1/media/…, /uploads/…) or https.
      allowedSchemesByTag: { img: ['https'] },
      transformTags: {
        ...this.config.transformTags,
        img: (_tag, attribs) => ({ tagName: 'img', attribs: { ...attribs, src: imageSrc(attribs.src ?? '') ?? '' } }),
      },
      exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src,
    });
  }

  /** Plain-text projection for FTS (courses.full_description_plain). */
  toPlainText(html: string): string {
    return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
      .replace(/\s+/g, ' ')
      .trim();
  }
}
