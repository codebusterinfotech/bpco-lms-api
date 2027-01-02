"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ssoBadTestCodeCounter = exports.SSO_TEST_CODE_MIN = exports.ssoBadTokenCounter = exports.SSO_TOKEN_MAX_AHEAD_SEC = exports.SSO_TOKEN_MAX_AGE_SEC = exports.SSO_REFUSED_ROLES = exports.ssoBadKeyCounter = exports.SSO_BAD_KEY_WINDOW_SEC = exports.SSO_BAD_KEY_LIMIT = exports.SSO_LINK_TTL_SEC = exports.SSO_KEY_MIN_LENGTH = void 0;
exports.ssoApiKey = ssoApiKey;
exports.ssoEnabled = ssoEnabled;
exports.ssoKeepSignedIn = ssoKeepSignedIn;
exports.learnerOnly = learnerOnly;
exports.assertSsoRule = assertSsoRule;
exports.ssoEncKey = ssoEncKey;
exports.ssoTokenEnabled = ssoTokenEnabled;
exports.ssoTestPage = ssoTestPage;
exports.ssoTestCode = ssoTestCode;
const common_1 = require("@nestjs/common");
exports.SSO_KEY_MIN_LENGTH = 32;
function ssoApiKey() {
    const key = (process.env.SSO_API_KEY ?? '').trim();
    return key.length >= exports.SSO_KEY_MIN_LENGTH ? key : null;
}
function ssoEnabled() {
    return ssoApiKey() !== null || ssoEncKey() !== null;
}
function ssoKeepSignedIn() {
    return (process.env.SSO_KEEP_SIGNED_IN ?? '').trim().toLowerCase() === 'true';
}
exports.SSO_LINK_TTL_SEC = 60;
exports.SSO_BAD_KEY_LIMIT = 20;
exports.SSO_BAD_KEY_WINDOW_SEC = 15 * 60;
const ssoBadKeyCounter = (ip) => `sso:badkey:${ip}`;
exports.ssoBadKeyCounter = ssoBadKeyCounter;
exports.SSO_REFUSED_ROLES = ['tenant_admin', 'super_admin'];
function learnerOnly(roles) {
    return roles.every((r) => r === 'learner');
}
function assertSsoRule(roles, method) {
    if (ssoEnabled() && method !== 'sso' && learnerOnly(roles)) {
        throw new common_1.ForbiddenException({
            code: 'AUTH_SSO_REQUIRED',
            message: "This account signs in through your organisation's app.",
        });
    }
}
const SSO_ENC_KEY_SIZES = [16, 24, 32];
function ssoEncKey() {
    const key = Buffer.from((process.env.SSO_ENC_KEY ?? '').trim(), 'utf8');
    return SSO_ENC_KEY_SIZES.includes(key.length) ? key : null;
}
function ssoTokenEnabled() {
    return ssoEncKey() !== null;
}
exports.SSO_TOKEN_MAX_AGE_SEC = 120;
exports.SSO_TOKEN_MAX_AHEAD_SEC = 120;
const ssoBadTokenCounter = (ip) => `sso:badtoken:${ip}`;
exports.ssoBadTokenCounter = ssoBadTokenCounter;
function ssoTestPage() {
    return ssoTokenEnabled() && (process.env.SSO_TEST_PAGE ?? '').trim().toLowerCase() === 'true' && ssoTestCode() !== null;
}
exports.SSO_TEST_CODE_MIN = 8;
function ssoTestCode() {
    const code = (process.env.SSO_TEST_CODE ?? '').trim();
    return code.length >= exports.SSO_TEST_CODE_MIN ? code : null;
}
const ssoBadTestCodeCounter = (ip) => `sso:badtestcode:${ip}`;
exports.ssoBadTestCodeCounter = ssoBadTestCodeCounter;
//# sourceMappingURL=sso.js.map