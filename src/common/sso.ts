// src/common/sso.ts
//
// SW17 (client copy): sign-in from the client's own app. With SSO_API_KEY set, the client's
// app asks POST /sso/login-link for a one-time address that signs a person in, and people who
// are only learners can sign in no other way. Read on each call, like single-workspace.ts.
// Empty (or shorter than 32 characters) = off: the normal product, which is what the tests run.
import { ForbiddenException } from '@nestjs/common';

export const SSO_KEY_MIN_LENGTH = 32;

/** The key the client's app sends, or null when SSO is off. */
export function ssoApiKey(): string | null {
  const key = (process.env.SSO_API_KEY ?? '').trim();
  return key.length >= SSO_KEY_MIN_LENGTH ? key : null;
}

/**
 * SSO is on with either way in: the key of POST /sso/login-link (SW17) or the shared key of the
 * client's own token (SW26, below). With it on, people who are only learners sign in through
 * the client's app only.
 */
export function ssoEnabled(): boolean {
  return ssoApiKey() !== null || ssoEncKey() !== null;
}

/**
 * How long a person stays signed in after coming in from the client's app.
 * Default (empty): the short session of a sign-in without "Keep me signed in": it ends after
 * SESSION_HOURS_NOT_KEPT (12) hours without use and when the browser is closed. So access
 * follows the client's app: a person who can no longer sign in there is out of the LMS soon,
 * and a shared computer does not keep the session. SSO_KEEP_SIGNED_IN=true gives the long
 * session of a normal sign-in (a learner: 180 days, renewed on use).
 */
export function ssoKeepSignedIn(): boolean {
  return (process.env.SSO_KEEP_SIGNED_IN ?? '').trim().toLowerCase() === 'true';
}

/** How long the one-time address works. The app sends the person on at once. */
export const SSO_LINK_TTL_SEC = 60;

/** Wrong keys from one address before it is stopped for the rest of the window. */
export const SSO_BAD_KEY_LIMIT = 20;
export const SSO_BAD_KEY_WINDOW_SEC = 15 * 60;
export const ssoBadKeyCounter = (ip: string): string => `sso:badkey:${ip}`;

/** These sign in on the admin page with their password: a leaked key must not open the workspace. */
export const SSO_REFUSED_ROLES = ['tenant_admin', 'super_admin'];

/** No role but learner (a person with no role row counts as a learner). */
export function learnerOnly(roles: string[]): boolean {
  return roles.every((r) => r === 'learner');
}

/**
 * With SSO on, a person who is only a learner gets a session through the client's app and
 * no other way (password, Google, invite link). Admin-app roles keep their password sign-in.
 */
export function assertSsoRule(roles: string[], method: string): void {
  if (ssoEnabled() && method !== 'sso' && learnerOnly(roles)) {
    throw new ForbiddenException({
      code: 'AUTH_SSO_REQUIRED',
      message: "This account signs in through your organisation's app.",
    });
  }
}

// ---- SW26: sign-in the way the client's own apps do it (an encrypted token in the address) ----
//
// The client's main app sends the person's browser to <learner site>/sso?t=<token>. The token
// is "<person number>;<anything>;<unix seconds>", encrypted with AES-CBC under a key both
// sides know (the first 16 bytes of the key are the IV), then base64. It works for
// SSO_TOKEN_MAX_AGE_SEC. The person number is matched with the Employee ID of a person here.

/** AES takes a key of 16, 24 or 32 bytes. */
const SSO_ENC_KEY_SIZES = [16, 24, 32];

/** The key shared with the client's app (its text as bytes), or null when this way in is off. */
export function ssoEncKey(): Buffer | null {
  const key = Buffer.from((process.env.SSO_ENC_KEY ?? '').trim(), 'utf8');
  return SSO_ENC_KEY_SIZES.includes(key.length) ? key : null;
}

export function ssoTokenEnabled(): boolean {
  return ssoEncKey() !== null;
}

/** How long a token works after the client's app made it (the client's own apps use the same). */
export const SSO_TOKEN_MAX_AGE_SEC = 120;
/** The two clocks may differ a little. A time further ahead is refused: such a token would never end. */
export const SSO_TOKEN_MAX_AHEAD_SEC = 120;

/** Tokens that cannot be read are counted per address, like wrong keys (SSO_BAD_KEY_LIMIT, SSO_BAD_KEY_WINDOW_SEC). */
export const ssoBadTokenCounter = (ip: string): string => `sso:badtoken:${ip}`;

/**
 * The test page (learner site, /sso-test) stands in for the client's app: a sign-in button for
 * every real learner (SW41). It needs no sign-in, so without more anybody who knows the address
 * could read the names and come in as any of them. It is therefore there only with its own
 * switch AND an access code on top of the key, and the code is asked with every call.
 */
export function ssoTestPage(): boolean {
  return ssoTokenEnabled() && (process.env.SSO_TEST_PAGE ?? '').trim().toLowerCase() === 'true' && ssoTestCode() !== null;
}

export const SSO_TEST_CODE_MIN = 8;

/** The access code of the test page, or null when none (or one that is too short) is set. */
export function ssoTestCode(): string | null {
  const code = (process.env.SSO_TEST_CODE ?? '').trim();
  return code.length >= SSO_TEST_CODE_MIN ? code : null;
}

/** Wrong access codes are counted per address, like wrong keys. */
export const ssoBadTestCodeCounter = (ip: string): string => `sso:badtestcode:${ip}`;
