"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEVICE_COOKIE_DAYS = exports.DEVICE_COOKIE = exports.OAUTH_STATE_TTL_SEC = exports.OAUTH_STATE_COOKIE = exports.CAPTCHA_FAIL_KEY_PREFIX = exports.CAPTCHA_FAIL_WINDOW_SEC = exports.CAPTCHA_AFTER_FAILURES = exports.PASSWORD_OTP_KEY_PREFIX = exports.MAX_PASSWORD_OTP_ATTEMPTS = exports.PASSWORD_OTP_TTL_MIN = exports.MAX_TWO_FACTOR_ATTEMPTS = exports.TWO_FACTOR_ADMIN_ROLES = exports.TWO_FACTOR_RESET_OTP_PREFIX = exports.TRUSTED_DEVICE_COOKIE = exports.TWO_FACTOR_PERSON_TRIES_PREFIX = exports.TWO_FACTOR_KEY_PREFIX = exports.TWO_FACTOR_TTL_SEC = exports.RECOVERY_CODE_COUNT = exports.totpIssuer = exports.TOTP_WINDOW = exports.TOTP_STEP_SEC = exports.PICKER_KEY_PREFIX = exports.EXCHANGE_KEY_PREFIX = exports.PICKER_TTL_SEC = exports.EXCHANGE_TTL_SEC = exports.RESET_TOKEN_TTL_MIN = exports.LOCK_DURATION_MIN = exports.MAX_FAILED_LOGINS = exports.REFRESH_GRACE_SEC = exports.SESSION_ADMIN_ROLES = exports.REFRESH_COOKIE = exports.ACCESS_COOKIE = void 0;
exports.sessionSettings = sessionSettings;
exports.accessTtlMs = accessTtlMs;
exports.twoFactorSettings = twoFactorSettings;
exports.newDeviceEmailForLearners = newDeviceEmailForLearners;
const brand_1 = require("../../common/brand");
exports.ACCESS_COOKIE = 'elevity_auth';
exports.REFRESH_COOKIE = 'elevity_refresh';
function sessionSettings() {
    const num = (v, fallback) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    return {
        learnerDays: num(process.env.SESSION_DAYS_LEARNER, 180),
        adminDays: num(process.env.SESSION_DAYS_ADMIN, 30),
        notKeptHours: num(process.env.SESSION_HOURS_NOT_KEPT, 12),
        maxDevices: Math.floor(num(process.env.SESSION_MAX_DEVICES, 3)),
    };
}
exports.SESSION_ADMIN_ROLES = ['tenant_admin', 'manager', 'instructor', 'super_admin'];
exports.REFRESH_GRACE_SEC = 60;
function accessTtlMs() {
    const raw = (process.env.JWT_ACCESS_TTL || '1h').trim();
    const m = /^(\d+)\s*(ms|s|m|h|d)?$/.exec(raw);
    if (!m)
        return 60 * 60 * 1000;
    const unit = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] ?? 's'];
    return Number(m[1]) * unit;
}
exports.MAX_FAILED_LOGINS = 5;
exports.LOCK_DURATION_MIN = 15;
exports.RESET_TOKEN_TTL_MIN = 60;
exports.EXCHANGE_TTL_SEC = 30;
exports.PICKER_TTL_SEC = 300;
exports.EXCHANGE_KEY_PREFIX = 'auth:exchange:';
exports.PICKER_KEY_PREFIX = 'auth:picker:';
exports.TOTP_STEP_SEC = 30;
exports.TOTP_WINDOW = 1;
const totpIssuer = () => (0, brand_1.displayName)();
exports.totpIssuer = totpIssuer;
exports.RECOVERY_CODE_COUNT = 10;
exports.TWO_FACTOR_TTL_SEC = 300;
exports.TWO_FACTOR_KEY_PREFIX = 'auth:2fa:';
exports.TWO_FACTOR_PERSON_TRIES_PREFIX = 'auth:2fatries:';
exports.TRUSTED_DEVICE_COOKIE = 'elevity_td';
exports.TWO_FACTOR_RESET_OTP_PREFIX = 'auth:2fareset:';
exports.TWO_FACTOR_ADMIN_ROLES = ['tenant_admin', 'manager', 'instructor', 'super_admin'];
function twoFactorSettings() {
    const num = (v, fallback) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    return {
        trustDays: num(process.env.TOTP_TRUST_DAYS, 30),
        resetWaitHours: num(process.env.TOTP_RESET_WAIT_HOURS, 24),
    };
}
exports.MAX_TWO_FACTOR_ATTEMPTS = 5;
exports.PASSWORD_OTP_TTL_MIN = 10;
exports.MAX_PASSWORD_OTP_ATTEMPTS = 5;
exports.PASSWORD_OTP_KEY_PREFIX = 'auth:pwotp:';
exports.CAPTCHA_AFTER_FAILURES = 3;
exports.CAPTCHA_FAIL_WINDOW_SEC = 900;
exports.CAPTCHA_FAIL_KEY_PREFIX = 'auth:capfail:';
exports.OAUTH_STATE_COOKIE = 'elevity_oauth_state';
exports.OAUTH_STATE_TTL_SEC = 300;
exports.DEVICE_COOKIE = 'elevity_dev';
exports.DEVICE_COOKIE_DAYS = 365;
function newDeviceEmailForLearners() {
    return process.env.NEW_DEVICE_EMAIL_LEARNERS === 'true';
}
//# sourceMappingURL=auth.constants.js.map