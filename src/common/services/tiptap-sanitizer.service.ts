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
    this.config = {
      allowedTags: [
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br',
        'ul', 'ol', 'li',
        'a', 'strong', 'em', 'u',
        'code', 'pre',
        'blockquote',
        'table', 'thead', 'tbody', 'tr', 'td', 'th',
        'img',
      ],
      allowedAttributes: {
        a: ['href', 'target', 'rel'],
        img: ['src', 'alt', 'width', 'height'],
        td: ['colspan', 'rowspan'],
        th: ['colspan', 'rowspan'],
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
      transformTags: {
        a: (_tag, attribs) => ({
          tagName: 'a',
          attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' },
        }),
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
  ): string {
    if (Buffer.byteLength(input, 'utf8') > maxBytes) {
      throw new UnprocessableEntityException({
        error: { code, message: `Content exceeds the ${maxBytes}-byte limit.` },
      });
    }
    return sanitizeHtml(input, this.config);
  }

  /** Plain-text projection for FTS (courses.full_description_plain). */
  toPlainText(html: string): string {
    return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
      .replace(/\s+/g, ' ')
      .trim();
  }
}
