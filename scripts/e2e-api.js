// scripts/e2e-api.js
//
// Starts the built API (dist/) on the e2e database for the admin and learner real-stack tests, the same
// way CI does: the CI test key, rate limits off, and NO Bunny settings, so test uploads go to
// the local uploads/ folder and never reach a real Bunny zone (found 2026-11-07 with LF40).
// Values set here win over .env (dotenv and Nest never override an existing variable).
// Usage: npm run build && DATABASE_NAME=elevity_hub_e2e npm run e2e:seed && npm run e2e:api
Object.assign(process.env, {
  DATABASE_NAME: 'elevity_hub_e2e',
  INTERNAL_KEYS_FROM_MARKETING: 'mk-e2e-ui:e2e-ui-internal-secret-0123456789abcdef',
  RATE_LIMITS_DISABLED: 'true',
  // SW1: the browser suites run the normal multi-workspace product, whatever the local .env says.
  SINGLE_WORKSPACE: '',
  SINGLE_WORKSPACE_URL: '',
  BRAND_NAME: '', // SW60: the tests run the normal product
  // SW17: and without sign-in from the client's app (a key would close the password sign-in for learners).
  SSO_API_KEY: '',
  SSO_KEEP_SIGNED_IN: '',
  // SW26: and without the token sign-in of the client's apps and its test page.
  SSO_ENC_KEY: '',
  SSO_TEST_PAGE: '',
  SSO_TEST_CODE: '',
  BUNNY_STORAGE_ZONE: '',
  BUNNY_STORAGE_KEY: '',
  BUNNY_STORAGE_HOST: '',
  BUNNY_STORAGE_CDN_HOST: '',
  BUNNY_STORAGE_TOKEN_KEY: '',
  BUNNY_STREAM_LIBRARY_ID: '',
  BUNNY_STREAM_API_KEY: '',
  BUNNY_STREAM_CDN_HOSTNAME: '',
  BUNNY_TOKEN_AUTH_KEY: '',
});
require('../dist/main');
