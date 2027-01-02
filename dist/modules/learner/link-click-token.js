"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LINK_CLICK_TTL_MS = void 0;
exports.signLinkClick = signLinkClick;
exports.readLinkClick = readLinkClick;
const crypto_1 = require("crypto");
const PURPOSE = 'op182-link-click';
exports.LINK_CLICK_TTL_MS = 12 * 3600_000;
function secret() {
    const key = process.env.JWT_ACCESS_SECRET;
    if (!key)
        throw new Error('JWT_ACCESS_SECRET is not set');
    return key;
}
const mac = (body) => (0, crypto_1.createHmac)('sha256', secret()).update(`${PURPOSE}.${body}`).digest('base64url');
function signLinkClick(c, nowMs = Date.now()) {
    const body = Buffer.from(JSON.stringify({ ...c, x: nowMs + exports.LINK_CLICK_TTL_MS })).toString('base64url');
    return `${body}.${mac(body)}`;
}
function readLinkClick(token, nowMs = Date.now()) {
    const [body, sig, extra] = (token ?? '').split('.');
    if (!body || !sig || extra !== undefined)
        return null;
    const want = Buffer.from(mac(body));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !(0, crypto_1.timingSafeEqual)(want, got))
        return null;
    let claims;
    try {
        claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    }
    catch {
        return null;
    }
    const ok = (v) => typeof v === 'string' && v.length > 0;
    if (!ok(claims.s) || !ok(claims.e) || !ok(claims.l) || !ok(claims.u) || typeof claims.x !== 'number')
        return null;
    return { claims, expired: nowMs > claims.x };
}
//# sourceMappingURL=link-click-token.js.map