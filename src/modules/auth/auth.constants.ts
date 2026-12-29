// src/modules/auth/auth.constants.ts
import { displayName } from '../../common/brand';
export const ACCESS_COOKIE = 'elevity_auth';
export const REFRESH_COOKIE = 'elevity_refresh';

/**
 * Session length by role + "Keep me signed in" + device limit (DEC-22, BP-1.4).
 * Env-driven for now; later fed by the marketing super admin settings.
 */
export function sessionSettings(): {
  learnerDays: number;
  adminDays: number;
  notKeptHours: number;
  maxDevices: number;
} {
  const num = (v: string | undefined, fallback: number) => {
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
/** Roles that get the shorter admin session (DEC-22). */
export const SESSION_ADMIN_ROLES = ['tenant_admin', 'manager', 'instructor', 'super_admin'];
/**
 * A refresh token replaced less than this long ago still renews the access
 * token (two tabs / requests renewing together); after it, reuse = stolen.
 */
export const REFRESH_GRACE_SEC = 60;

/** Access token (JWT) lifetime, from JWT_ACCESS_TTL ("1h", "15m", "3600"). The access cookie lives as long. */
export function accessTtlMs(): number {
  const raw = (process.env.JWT_ACCESS_TTL || '1h').trim();
  const m = /^(\d+)\s*(ms|s|m|h|d)?$/.exec(raw);
  if (!m) return 60 * 60 * 1000;
  const unit = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] ?? 's']!;
  return Number(m[1]) * unit;
}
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
/** The name in the person's authenticator app (SW60: the client's, when BRAND_NAME is set). */
export const totpIssuer = (): string => displayName();
export const RECOVERY_CODE_COUNT = 10;
export const TWO_FACTOR_TTL_SEC = 300; // 5-min post-password challenge
export const TWO_FACTOR_KEY_PREFIX = 'auth:2fa:';
/** SEC82: sign-in codes compared for one person (all their sign-in steps), counted before each compare. */
export const TWO_FACTOR_PERSON_TRIES_PREFIX = 'auth:2fatries:';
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
/**
 * Device cookie for new-device sign-in emails (BP-1.6): one random id per
 * browser, on the parent domain when it matches, else host-only.
 */
export const DEVICE_COOKIE = 'elevity_dev';
export const DEVICE_COOKIE_DAYS = 365;
/** New-device email for learners (admins always get it). Off by default (DEC-25). */
export function newDeviceEmailForLearners(): boolean {
  return process.env.NEW_DEVICE_EMAIL_LEARNERS === 'true';
}

export interface AccessTokenPayload {
  sub: string; // tenant user id
  tenant_id: string;
  subdomain: string;
  roles: string[];
  jti: string;
}
