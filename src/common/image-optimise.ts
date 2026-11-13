// src/common/image-optimise.ts
//
// LF67: every LMS picture upload is saved as a light WebP (user 2026-11-13). Camera
// photos of 5 MB and 45 megapixels made the admin gallery cards stay empty for 15 s
// or more, and learners downloaded the same originals. Only the WebP is kept.
import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

/** The longest side each kind of picture is shrunk to (never enlarged). */
export const IMAGE_MAX_EDGE = {
  gallery: 2400, // learners can zoom
  textImage: 1600,
  courseCover: 1920,
  squareThumb: 800, // course square thumbnail, audio cover
} as const;

export type ImageKind = keyof typeof IMAGE_MAX_EDGE;

export const WEBP_QUALITY = 80;

export const IMAGE_UNREADABLE_MESSAGE =
  'This picture could not be read. Please save it again as JPG or PNG and upload it.';

function unreadable(): BadRequestException {
  return new BadRequestException({ error: { code: 'image_unreadable', message: IMAGE_UNREADABLE_MESSAGE } });
}

/**
 * The picture as an optimised WebP: turned the right way up, hidden photo details
 * (GPS, camera) removed, shrunk to the kind's longest side, transparency and
 * animation kept. A file sharp cannot read is refused with a clear message.
 */
export async function optimiseImage(input: Buffer, kind: ImageKind): Promise<Buffer> {
  const max = IMAGE_MAX_EDGE[kind];
  try {
    const meta = await sharp(input, { animated: true }).metadata();
    const animated = (meta.pages ?? 1) > 1;
    let img = sharp(input, { animated, failOn: 'error' });
    // EXIF orientation only exists on still photos; rotate() also drops the tag.
    if (!animated) img = img.rotate();
    // sharp writes no EXIF, GPS or ICC details unless asked (withMetadata), so they go.
    return await img
      .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
  } catch {
    throw unreadable();
  }
}

/**
 * Same for a picture sent as a `data:image/...;base64` text (course cover, square
 * thumbnail, audio cover): returns a WebP data URL. Anything else (a stored key,
 * a link, null to clear) is returned unchanged. Size and type are checked before
 * this by assertDataUrlWithin().
 */
export async function optimiseImageDataUrl<T extends string | null | undefined>(
  value: T,
  kind: ImageKind,
): Promise<T | string> {
  if (typeof value !== 'string' || !/^data:image\//i.test(value)) return value;
  const comma = value.indexOf(',');
  if (comma === -1) throw unreadable();
  const webp = await optimiseImage(Buffer.from(value.slice(comma + 1), 'base64'), kind);
  return `data:image/webp;base64,${webp.toString('base64')}`;
}
