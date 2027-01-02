"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MEDIA_TYPES = void 0;
exports.mediaExtension = mediaExtension;
exports.MEDIA_TYPES = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
};
const ascii = (b, at, text) => b.length >= at + text.length && b.toString('latin1', at, at + text.length) === text;
function mediaExtension(b, kind) {
    switch (kind) {
        case 'pdf':
            return ascii(b, 0, '%PDF-') ? '.pdf' : null;
        case 'gallery':
            if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
                return '.jpg';
            if (ascii(b, 0, '\x89PNG\r\n\x1a\n'))
                return '.png';
            if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a'))
                return '.gif';
            if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP'))
                return '.webp';
            return null;
        case 'audio':
            if (ascii(b, 0, 'ID3'))
                return '.mp3';
            if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ((b[1] >> 1) & 3) !== 0)
                return '.mp3';
            if (ascii(b, 4, 'ftyp'))
                return '.m4a';
            return null;
        case 'videos':
            if (ascii(b, 4, 'ftyp'))
                return ascii(b, 8, 'qt  ') ? '.mov' : '.mp4';
            if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
                return '.webm';
            return null;
    }
}
//# sourceMappingURL=media-file-type.js.map