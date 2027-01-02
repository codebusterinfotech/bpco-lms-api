"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SsoTokenError = void 0;
exports.readSsoToken = readSsoToken;
exports.makeSsoToken = makeSsoToken;
const crypto_1 = require("crypto");
const sso_1 = require("./sso");
class SsoTokenError extends Error {
    problem;
    constructor(problem) {
        super(`SSO token ${problem}`);
        this.problem = problem;
    }
}
exports.SsoTokenError = SsoTokenError;
const CIPHERS = { 16: 'aes-128-cbc', 24: 'aes-192-cbc', 32: 'aes-256-cbc' };
const BLOCK = 16;
const MAX_TOKEN_LENGTH = 1024;
const PERSON_NUMBER = /^[A-Za-z0-9._-]{1,50}$/;
const invalid = () => new SsoTokenError('invalid');
function readSsoToken(token, key, nowSec) {
    const b64 = String(token ?? '').trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    if (!b64 || b64.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64))
        throw invalid();
    const data = Buffer.from(b64, 'base64');
    if (data.length === 0 || data.length % BLOCK !== 0)
        throw invalid();
    let text;
    try {
        const decipher = (0, crypto_1.createDecipheriv)(CIPHERS[key.length], key, key.subarray(0, BLOCK));
        decipher.setAutoPadding(false);
        text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat([decipher.update(data), decipher.final()]));
    }
    catch {
        throw invalid();
    }
    const parts = text.split(';');
    if (parts.length < 3)
        throw invalid();
    const personNumber = parts[0].trim();
    const digits = parts[2].replace(/\D/g, '');
    if (!PERSON_NUMBER.test(personNumber) || !/^\d{1,12}$/.test(digits))
        throw invalid();
    const issuedAt = Number(digits);
    if (issuedAt - nowSec > sso_1.SSO_TOKEN_MAX_AHEAD_SEC)
        throw invalid();
    if (nowSec - issuedAt > sso_1.SSO_TOKEN_MAX_AGE_SEC)
        throw new SsoTokenError('expired');
    return { personNumber, issuedAt };
}
function makeSsoToken(personNumber, key, nowSec, middle = '') {
    const cipher = (0, crypto_1.createCipheriv)(CIPHERS[key.length], key, key.subarray(0, BLOCK));
    return Buffer.concat([cipher.update(`${personNumber};${middle};${nowSec}`, 'utf8'), cipher.final()]).toString('base64');
}
//# sourceMappingURL=sso-token.js.map