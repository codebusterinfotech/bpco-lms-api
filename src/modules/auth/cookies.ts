// src/modules/auth/cookies.ts
import { Response } from 'express';
import { ACCESS_COOKIE, REFRESH_COOKIE, accessTtlMs } from './auth.constants';

// Host-only cookies (no Domain attribute) → scoped to the exact subdomain
// (acme.localtest.me), so a session can never leak across tenants (PRD §1.3).
function baseOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
}

/**
 * Sets both auth cookies (BP-1.4, DEC-22):
 * - access cookie lives as long as the token inside it (JWT_ACCESS_TTL, 1 h);
 * - refresh cookie lives as long as the session;
 * - "Keep me signed in" unticked → browser-session cookies (no end date) for both.
 */
export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  opts: { persistent: boolean; sessionExpiresAt: Date },
): void {
  setAccessCookie(res, accessToken, opts.persistent);
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseOptions(),
    ...(opts.persistent ? { maxAge: Math.max(0, opts.sessionExpiresAt.getTime() - Date.now()) } : {}),
  });
}

/** Only the access cookie (renewal within the two-tab grace keeps the refresh cookie as is). */
export function setAccessCookie(res: Response, accessToken: string, persistent: boolean): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseOptions(),
    ...(persistent ? { maxAge: accessTtlMs() } : {}),
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { path: '/' });
  res.clearCookie(REFRESH_COOKIE, { path: '/' });
}
