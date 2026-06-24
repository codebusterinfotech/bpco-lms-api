// src/modules/auth/auth.constants.ts
export const ACCESS_COOKIE = 'elevity_auth';
export const REFRESH_COOKIE = 'elevity_refresh';

export const ACCESS_TTL_SEC = 60 * 60; // 1h
export const REFRESH_TTL_SEC = 60 * 60 * 24 * 90; // 90d

export const MAX_SESSIONS = 3; // §29.2
export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MIN = 15;
export const RESET_TOKEN_TTL_MIN = 60;

export interface AccessTokenPayload {
  sub: string; // tenant user id
  tenant_id: string;
  subdomain: string;
  roles: string[];
  jti: string;
}
