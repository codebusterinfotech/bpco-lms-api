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
