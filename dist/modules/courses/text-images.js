"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.textImageKey = textImageKey;
exports.withServedImages = withServedImages;
const media_url_1 = require("../../common/media-url");
function textImageKey(src) {
    if (!src)
        return null;
    if (src.startsWith('/uploads/'))
        return src.slice('/uploads/'.length).split('?')[0] || null;
    const key = (0, media_url_1.mediaKeyOf)(src);
    if (key)
        return key;
    const cdn = (0, media_url_1.cdnSigning)();
    if (cdn) {
        try {
            const u = new URL(src);
            if (u.hostname === cdn.host)
                return decodeURIComponent(u.pathname.slice(1)) || null;
        }
        catch {
            return null;
        }
    }
    return null;
}
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
function withServedImages(html, stored) {
    if (!stored.length || !html.includes('<img'))
        return html;
    const known = new Set(stored);
    return html.replace(/(<img\b[^>]*?\ssrc=")([^"]*)(")/g, (all, pre, src, post) => {
        const raw = src.replace(/&amp;/g, '&');
        return known.has(raw) ? `${pre}${attr((0, media_url_1.servedMediaUrl)(raw) ?? raw)}${post}` : all;
    });
}
//# sourceMappingURL=text-images.js.map