// test/setup/test-env.ts
//
// Environment for e2e tests. Runs before every test file and is also used by
// global-setup when it spawns the migration / seed / tenant scripts.
// Real env vars win over .env (dotenv and Nest ConfigModule never override them),
// so these values are what the app sees during tests.

export const TEST_DB_NAME = 'elevity_hub_test';

/** Test tenants created fresh by global-setup on every run. */
export const TEST_TENANTS = {
  main: { subdomain: 'testco', email: 'admin@testco.test', password: 'Test@12345' },
  other: { subdomain: 'otherco', email: 'admin@otherco.test', password: 'Other@12345' },
} as const;

export const TEST_ENV: Record<string, string> = {
  NODE_ENV: 'development',
  DATABASE_NAME: TEST_DB_NAME,
  // Never send real email from tests: blank every transport, so the mail
  // service falls back to its log-only stub.
  GMAIL_REFRESH_TOKEN: '',
  RESEND_API_KEY: '',
  MAIL_HOST: '',
  // Captcha off, so repeated failed-login tests are not blocked by Google.
  RECAPTCHA_SECRET_KEY: '',
  // Rate limits off for the suites (many sign-ins from one IP); the
  // rate-limit spec switches them on for itself (BP-1.6).
  RATE_LIMITS_DISABLED: 'true',
  // Never touch real Bunny from tests (found 2026-11-07 with LF40: uploads reached the zone in
  // the local .env). Blank, so files go to the local uploads/ folder and no CDN link is signed;
  // a test that needs CDN behaviour sets fake values itself (media-access).
  BUNNY_STORAGE_ZONE: '',
  BUNNY_STORAGE_KEY: '',
  BUNNY_STORAGE_HOST: '',
  BUNNY_STORAGE_CDN_HOST: '',
  BUNNY_STORAGE_TOKEN_KEY: '',
  BUNNY_STREAM_LIBRARY_ID: '',
  BUNNY_STREAM_API_KEY: '',
  BUNNY_STREAM_CDN_HOSTNAME: '',
  BUNNY_TOKEN_AUTH_KEY: '',
  // Same addresses as CI (LF70, OP87): the local .env sets CENTRAL_APP_URL to
  // http://app.localtest.me:4201 for the local apps, which made sign-in links
  // http with a port. Blank, so the default https://app.<TENANT_APP_DOMAIN> is
  // used; a test that needs the local form sets the value itself.
  CENTRAL_APP_URL: '',
  // SW1: a local .env may pin one workspace (single-workspace mode). The suites test the normal
  // product; single-workspace.e2e-spec.ts turns the mode on for itself.
  SINGLE_WORKSPACE: '',
  SINGLE_WORKSPACE_URL: '',
  BRAND_NAME: '', // SW60: the tests run the normal product
  // SW17: a local .env may hold the client app's key, which closes the password sign-in for
  // learners. The suites test the normal product; sso.e2e-spec.ts sets a key for itself.
  SSO_API_KEY: '',
  SSO_KEEP_SIGNED_IN: '',
  // SW26: the same for the key of the client apps' token and its test page; sso-token.e2e-spec.ts sets them for itself.
  SSO_ENC_KEY: '',
  SSO_TEST_PAGE: '',
  SSO_TEST_CODE: '',
};

Object.assign(process.env, TEST_ENV);
