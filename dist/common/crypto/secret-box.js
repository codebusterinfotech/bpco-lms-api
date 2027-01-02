"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resetSecretBoxKey = resetSecretBoxKey;
exports.encryptSecret = encryptSecret;
exports.decryptSecret = decryptSecret;
exports.decryptSecretSafe = decryptSecretSafe;
const crypto_1 = require("crypto");
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const VERSION = 'v1';
let cachedKey = null;
function key() {
    if (cachedKey)
        return cachedKey;
    const raw = process.env.EMAIL_ENCRYPTION_KEY ?? '';
    if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
        throw new Error('EMAIL_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with: openssl rand -hex 32');
    }
    cachedKey = Buffer.from(raw, 'hex');
    return cachedKey;
}
function resetSecretBoxKey() {
    cachedKey = null;
}
function encryptSecret(plaintext) {
    const iv = (0, crypto_1.randomBytes)(IV_BYTES);
    const cipher = (0, crypto_1.createCipheriv)(ALGORITHM, key(), iv);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}
function decryptSecret(payload) {
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) {
        throw new Error('Unrecognised encrypted payload.');
    }
    const [, iv, tag, ct] = parts;
    const decipher = (0, crypto_1.createDecipheriv)(ALGORITHM, key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}
function decryptSecretSafe(payload, fallback = '') {
    if (!payload)
        return fallback;
    try {
        return decryptSecret(payload);
    }
    catch {
        return fallback;
    }
}
//# sourceMappingURL=secret-box.js.map