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
  // Shared secret for /superadmin/* (test value only).
  SUPERADMIN_API_TOKEN: 'test-superadmin-token',
};

Object.assign(process.env, TEST_ENV);
