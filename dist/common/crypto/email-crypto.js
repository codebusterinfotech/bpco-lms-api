"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.emailTransformer = void 0;
exports.resetEmailCryptoKeys = resetEmailCryptoKeys;
exports.normalizeEmail = normalizeEmail;
exports.emailHash = emailHash;
exports.encryptEmail = encryptEmail;
exports.decryptEmail = decryptEmail;
exports.decryptEmailSafe = decryptEmailSafe;
exports.maskEmail = maskEmail;
exports.isEmailLike = isEmailLike;
exports.nameOrEmailSearchSql = nameOrEmailSearchSql;
const crypto_1 = require("crypto");
const secret_box_1 = require("./secret-box");
let cachedHashKey = null;
function hashKey() {
    if (cachedHashKey)
        return cachedHashKey;
    const raw = process.env.EMAIL_HASH_KEY ?? '';
    if (raw.length < 32) {
        throw new Error('EMAIL_HASH_KEY must be at least 32 characters. Generate one with: openssl rand -hex 32');
    }
    cachedHashKey = Buffer.from(raw, 'utf8');
    return cachedHashKey;
}
function resetEmailCryptoKeys() {
    cachedHashKey = null;
    (0, secret_box_1.resetSecretBoxKey)();
}
function normalizeEmail(email) {
    return email.trim().toLowerCase();
}
function emailHash(email) {
    return (0, crypto_1.createHmac)('sha256', hashKey()).update(normalizeEmail(email)).digest('hex');
}
function encryptEmail(email) {
    return (0, secret_box_1.encryptSecret)(normalizeEmail(email));
}
function decryptEmail(payload) {
    return (0, secret_box_1.decryptSecret)(payload);
}
function decryptEmailSafe(payload) {
    if (!payload)
        return '';
    return (0, secret_box_1.decryptSecretSafe)(payload, '(unavailable)');
}
function maskEmail(email) {
    const [local, domain] = normalizeEmail(email).split('@');
    if (!domain)
        return '•••';
    const head = local.slice(0, 2);
    return `${head}${'•'.repeat(Math.max(3, local.length - 2))}@${domain}`;
}
exports.emailTransformer = {
    to: (value) => (value == null ? null : encryptEmail(value)),
    from: (value) => (value == null ? null : decryptEmailSafe(value)),
};
function isEmailLike(term) {
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(term.trim());
}
function nameOrEmailSearchSql(alias, term, params) {
    params.push(`%${term}%`);
    const clauses = [`${alias}.name ILIKE $${params.length}`];
    if (isEmailLike(term)) {
        params.push(emailHash(term));
        clauses.push(`${alias}.email_hash = $${params.length}`);
    }
    return `(${clauses.join(' OR ')})`;
}
//# sourceMappingURL=email-crypto.js.map