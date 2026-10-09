// src/modules/auth/auth.constants.ts
export const ACCESS_COOKIE = 'elevity_auth';
export const REFRESH_COOKIE = 'elevity_refresh';

export const ACCESS_TTL_SEC = 60 * 60 * 24 * 60; // 60d (login token)
export const REFRESH_TTL_SEC = 60 * 60 * 24 * 90; // 90d

export const MAX_SESSIONS = 3; // §29.2
export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MIN = 15;
export const RESET_TOKEN_TTL_MIN = 60;

// Central-login → exchange choreography (api-spec §7, implementation-notes §7).
export const EXCHANGE_TTL_SEC = 30; // 30-sec single-use token
export const PICKER_TTL_SEC = 300; // 5-min single-use token
export const EXCHANGE_KEY_PREFIX = 'auth:exchange:';
export const PICKER_KEY_PREFIX = 'auth:picker:';

// TOTP second factor (admin login).
export const TOTP_STEP_SEC = 30; // RFC 6238 default time step
export const TOTP_WINDOW = 1; // accept ±1 step (clock drift)
export const TOTP_ISSUER = 'Elevity Hub';
export const RECOVERY_CODE_COUNT = 10;
export const TWO_FACTOR_TTL_SEC = 300; // 5-min post-password challenge
export const TWO_FACTOR_KEY_PREFIX = 'auth:2fa:';
/** Host-only cookie holding a "trust this device" token (per workspace address, DEC-24). */
export const TRUSTED_DEVICE_COOKIE = 'elevity_td';
/** Redis key prefix for the emailed code that confirms a self-serve 2FA reset. */
export const TWO_FACTOR_RESET_OTP_PREFIX = 'auth:2fareset:';
/** Admin roles that "Require 2FA for admins" applies to. */
export const TWO_FACTOR_ADMIN_ROLES = ['tenant_admin', 'manager', 'instructor', 'super_admin'];

/**
 * 2FA timings (DEC-24, DEC-17). Env-driven for now; later fed by the marketing
 * super admin settings over the internal API.
 */
export function twoFactorSettings(): { trustDays: number; resetWaitHours: number } {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    trustDays: num(process.env.TOTP_TRUST_DAYS, 30),
    resetWaitHours: num(process.env.TOTP_RESET_WAIT_HOURS, 24),
  };
}
export const MAX_TWO_FACTOR_ATTEMPTS = 5; // per challenge, then it burns

// Self-service password change by emailed OTP (the alternative to a link).
export const PASSWORD_OTP_TTL_MIN = 10;
export const MAX_PASSWORD_OTP_ATTEMPTS = 5;
export const PASSWORD_OTP_KEY_PREFIX = 'auth:pwotp:';

// reCAPTCHA v3 on login — shown only after repeated failures.
export const CAPTCHA_AFTER_FAILURES = 3;
export const CAPTCHA_FAIL_WINDOW_SEC = 900; // 15 min
export const CAPTCHA_FAIL_KEY_PREFIX = 'auth:capfail:';

// Google OAuth CSRF state (api-spec §6.1).
export const OAUTH_STATE_COOKIE = 'elevity_oauth_state';
export const OAUTH_STATE_TTL_SEC = 300; // 5 min

export interface AccessTokenPayload {
  sub: string; // tenant user id
  tenant_id: string;
  subdomain: string;
  roles: string[];
  jti: string;
}
