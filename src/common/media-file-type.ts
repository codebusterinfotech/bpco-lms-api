// src/common/media-file-type.ts
//
// SEC52: an upload's type is what its bytes are, not what the browser says or the
// file name ends with. The server picks the stored extension from the bytes, and
// /media/ answers with a type from this list only, so nothing stored can open as a page.

/** The types /media/ may answer with, by stored extension. */
export const MEDIA_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', // older uploads kept the browser's name
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
};

export type MediaKind = 'videos' | 'audio' | 'pdf' | 'gallery';

const ascii = (b: Buffer, at: number, text: string) => b.length >= at + text.length && b.toString('latin1', at, at + text.length) === text;

/** The extension for these bytes when they really are a file of this kind, else null. */
export function mediaExtension(b: Buffer, kind: MediaKind): string | null {
  switch (kind) {
    case 'pdf':
      return ascii(b, 0, '%PDF-') ? '.pdf' : null;
    case 'gallery':
      if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
      if (ascii(b, 0, '\x89PNG\r\n\x1a\n')) return '.png';
      if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return '.gif';
      if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return '.webp';
      return null;
    case 'audio': // the lesson stores mp3 or m4a only
      if (ascii(b, 0, 'ID3')) return '.mp3';
      // MPEG audio frame sync; layer bits 00 would be raw AAC, not MP3.
      if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ((b[1] >> 1) & 3) !== 0) return '.mp3';
      if (ascii(b, 4, 'ftyp')) return '.m4a';
      return null;
    case 'videos':
      if (ascii(b, 4, 'ftyp')) return ascii(b, 8, 'qt  ') ? '.mov' : '.mp4';
      if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.webm';
      return null;
  }
}
