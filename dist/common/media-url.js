"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SAFE_KEY = void 0;
exports.cdnSigning = cdnSigning;
exports.mediaKeyOf = mediaKeyOf;
exports.ownedByCurrentWorkspace = ownedByCurrentWorkspace;
exports.linkExpiry = linkExpiry;
exports.signCdnLink = signCdnLink;
exports.servedMediaUrl = servedMediaUrl;
const crypto_1 = require("crypto");
const async_context_1 = require("./context/async-context");
const MEDIA_PREFIX = '/api/v1/media/';
exports.SAFE_KEY = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
const LINK_SECONDS = 2 * 3600;
const WINDOW_SECONDS = 3600;
function cdnSigning() {
    const host = (process.env.BUNNY_STORAGE_CDN_HOST ?? '').trim();
    const tokenKey = (process.env.BUNNY_STORAGE_TOKEN_KEY ?? '').trim();
    return host && tokenKey ? { host, tokenKey } : null;
}
function mediaKeyOf(stored) {
    if (!stored)
        return null;
    let key;
    if (stored.startsWith(MEDIA_PREFIX)) {
        key = stored.slice(MEDIA_PREFIX.length);
    }
    else if (/^https?:\/\//i.test(stored)) {
        try {
            const u = new URL(stored);
            if (!u.hostname.endsWith('.b-cdn.net'))
                return null;
            key = decodeURIComponent(u.pathname.slice(1));
        }
        catch {
            return null;
        }
    }
    else if (stored.startsWith('t/')) {
        key = stored;
    }
    else {
        return null;
    }
    key = key.split('?')[0];
    return exports.SAFE_KEY.test(key) ? key : null;
}
function ownedByCurrentWorkspace(key) {
    const tenantId = async_context_1.requestContext.getStore()?.tenantId;
    const [root, owner] = key.split('/');
    return !!tenantId && root === 't' && owner === tenantId;
}
function linkExpiry(nowMs = Date.now()) {
    return Math.ceil((Math.floor(nowMs / 1000) + LINK_SECONDS) / WINDOW_SECONDS) * WINDOW_SECONDS;
}
function signCdnLink(host, tokenKey, key, expires) {
    const path = `/${key}`;
    const token = (0, crypto_1.createHash)('sha256')
        .update(tokenKey + path + expires)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    return `https://${host}${path}?token=${token}&expires=${expires}`;
}
function servedMediaUrl(stored, nowMs = Date.now()) {
    if (!stored)
        return null;
    const key = mediaKeyOf(stored);
    if (!key)
        return stored;
    const cdn = cdnSigning();
    if (cdn && ownedByCurrentWorkspace(key))
        return signCdnLink(cdn.host, cdn.tokenKey, key, linkExpiry(nowMs));
    return `${MEDIA_PREFIX}${key}`;
}
//# sourceMappingURL=media-url.js.map