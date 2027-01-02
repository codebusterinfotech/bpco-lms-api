"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INTERNAL_WINDOW_SEC = exports.INTERNAL_HEADERS = void 0;
exports.canonicalRequest = canonicalRequest;
exports.signCanonical = signCanonical;
exports.signaturesMatch = signaturesMatch;
exports.signInternalRequest = signInternalRequest;
exports.parseKeys = parseKeys;
exports.signJumpToken = signJumpToken;
exports.verifyJumpToken = verifyJumpToken;
const crypto_1 = require("crypto");
exports.INTERNAL_HEADERS = {
    keyId: 'x-elevity-key-id',
    timestamp: 'x-elevity-timestamp',
    requestId: 'x-elevity-request-id',
    signature: 'x-elevity-signature',
};
exports.INTERNAL_WINDOW_SEC = 300;
function canonicalRequest(method, path, timestamp, requestId, body) {
    const bodyHash = (0, crypto_1.createHash)('sha256').update(body ?? '').digest('hex');
    return [method.toUpperCase(), path, timestamp, requestId, bodyHash].join('\n');
}
function signCanonical(secret, canonical) {
    return (0, crypto_1.createHmac)('sha256', secret).update(canonical).digest('hex');
}
function signaturesMatch(a, b) {
    const x = Buffer.from(a ?? '', 'hex');
    const y = Buffer.from(b ?? '', 'hex');
    return x.length === y.length && x.length > 0 && (0, crypto_1.timingSafeEqual)(x, y);
}
function signInternalRequest(input) {
    const timestamp = String(Math.floor((input.now ?? Date.now()) / 1000));
    const requestId = input.requestId ?? (0, crypto_1.randomUUID)();
    const signature = signCanonical(input.secret, canonicalRequest(input.method, input.path, timestamp, requestId, input.body ?? ''));
    return {
        [exports.INTERNAL_HEADERS.keyId]: input.keyId,
        [exports.INTERNAL_HEADERS.timestamp]: timestamp,
        [exports.INTERNAL_HEADERS.requestId]: requestId,
        [exports.INTERNAL_HEADERS.signature]: signature,
    };
}
function parseKeys(raw) {
    const keys = new Map();
    for (const part of (raw ?? '').split(',')) {
        const i = part.indexOf(':');
        if (i <= 0)
            continue;
        const id = part.slice(0, i).trim();
        const secret = part.slice(i + 1).trim();
        if (id && secret)
            keys.set(id, secret);
    }
    return keys;
}
function signJumpToken(keyId, secret, payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${keyId}.${body}.${signCanonical(secret, `jump\n${keyId}\n${body}`)}`;
}
function verifyJumpToken(token, keys, nowSec = Math.floor(Date.now() / 1000)) {
    const [keyId, body, sig] = (token ?? '').split('.');
    if (!keyId || !body || !sig)
        return { ok: false, reason: 'malformed' };
    const secret = keys.get(keyId);
    if (!secret)
        return { ok: false, reason: 'unknown_key' };
    if (!signaturesMatch(sig, signCanonical(secret, `jump\n${keyId}\n${body}`)))
        return { ok: false, reason: 'bad_signature' };
    let payload;
    try {
        payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    }
    catch {
        return { ok: false, reason: 'malformed' };
    }
    if (typeof payload.x !== 'number' || payload.x < nowSec)
        return { ok: false, reason: 'expired' };
    return { ok: true, payload };
}
//# sourceMappingURL=internal-signing.js.map