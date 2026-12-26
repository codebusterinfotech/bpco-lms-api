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

/** SSO is on: people who are only learners sign in through the client's app only. */
export function ssoEnabled(): boolean {
  return ssoApiKey() !== null;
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
