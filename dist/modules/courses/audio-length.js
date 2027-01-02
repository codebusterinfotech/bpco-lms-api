"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.audioLengthSeconds = audioLengthSeconds;
const music_metadata_1 = require("music-metadata");
async function audioLengthSeconds(buffer, mimetype) {
    try {
        const { format } = await (0, music_metadata_1.parseBuffer)(buffer, { mimeType: mimetype, size: buffer.length }, { duration: true });
        return format.duration && format.duration > 0 ? Math.round(format.duration) : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=audio-length.js.map