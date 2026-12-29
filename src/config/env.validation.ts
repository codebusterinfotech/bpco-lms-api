// src/config/env.validation.ts
import * as Joi from 'joi';

// NOTE (Phase 0): the third-party provider secrets (Spaces, Bunny, Resend, Razorpay,
// Google) are marked optional so the app boots locally before those accounts exist.
// They become required as the modules that use them land. DB / Redis / JWT / Cookie
// stay required — the app cannot function without them.

/** OP141: required on production when Bunny Storage is set up (zone and access key), else optional. */
const requiredWithStorageOnProduction = (name: string) => {
  const message = `${name} is required on production when Bunny Storage is set (OP141: lesson files must use signed CDN links).`;
  const optional = Joi.string().allow('').optional();
  return Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.when('BUNNY_STORAGE_ZONE', {
      is: Joi.string().min(1).required(),
      then: Joi.when('BUNNY_STORAGE_KEY', {
        is: Joi.string().min(1).required(),
        then: Joi.string().min(1).required().messages({ 'any.required': message, 'string.empty': message }),
        otherwise: optional,
      }),
      otherwise: optional,
    }),
    otherwise: optional,
  });
};

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'staging', 'production')
    .default('development'),
  PORT: Joi.number().default(3000),

  // Database
  DATABASE_HOST: Joi.string().required(),
  DATABASE_PORT: Joi.number().default(5432),
  DATABASE_USER: Joi.string().required(),
  DATABASE_PASSWORD: Joi.string().required(),
  DATABASE_NAME: Joi.string().required(),
  DATABASE_SSL: Joi.boolean().default(false),

  // Redis
  REDIS_HOST: Joi.string().required(),
  REDIS_PORT: Joi.number().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').default(''),

  // JWT
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: Joi.string().default('1h'),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_TTL: Joi.string().default('90d'),

  // Email at rest — see common/crypto/email-crypto.ts. Required: without these
  // the app cannot read or write a single user row.
  //   EMAIL_ENCRYPTION_KEY: openssl rand -hex 32  (exactly 64 hex chars)
  //   EMAIL_HASH_KEY:       openssl rand -hex 32  (any secret ≥32 chars)
  // Rotating either one requires re-running scripts/encrypt-emails.ts.
  EMAIL_ENCRYPTION_KEY: Joi.string().length(64).hex().required(),
  EMAIL_HASH_KEY: Joi.string().min(32).required(),

  // Cookies
  COOKIE_SECRET: Joi.string().min(32).required(),
  COOKIE_DOMAIN: Joi.string().required(), // 'elevityhub.com' in prod, 'localtest.me' in dev

  // Storage (DO Spaces, S3-compatible) — Phase 0: optional
  SPACES_ENDPOINT: Joi.string().optional().allow(''),
  SPACES_REGION: Joi.string().optional().allow(''),
  SPACES_BUCKET: Joi.string().optional().allow(''),
  SPACES_ACCESS_KEY: Joi.string().optional().allow(''),
  SPACES_SECRET_KEY: Joi.string().optional().allow(''),

  // Bunny — Phase 0: optional
  BUNNY_STREAM_LIBRARY_ID: Joi.string().optional().allow(''),
  BUNNY_STREAM_API_KEY: Joi.string().optional().allow(''),
  BUNNY_STREAM_CDN_HOSTNAME: Joi.string().optional().allow(''),
  // SEC84: the Stream library's embed token key. On production, a Stream library without it would
  // hand out permanent unsigned video links, so the API refuses to start. Local can run without it.
  BUNNY_TOKEN_AUTH_KEY: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.when('BUNNY_STREAM_LIBRARY_ID', {
      is: Joi.string().min(1).required(),
      then: Joi.string().min(1).required().messages({
        'any.required': 'BUNNY_TOKEN_AUTH_KEY is required on production when BUNNY_STREAM_LIBRARY_ID is set (SEC84).',
        'string.empty': 'BUNNY_TOKEN_AUTH_KEY is required on production when BUNNY_STREAM_LIBRARY_ID is set (SEC84).',
      }),
      otherwise: Joi.string().allow('').optional(),
    }),
    otherwise: Joi.string().allow('').optional(),
  }),
  // Bunny Storage (files: video, audio, pdf, gallery) — optional; falls back to
  // the local /uploads pipeline when unset.
  BUNNY_STORAGE_ZONE: Joi.string().optional().allow(''),
  BUNNY_STORAGE_KEY: Joi.string().optional().allow(''),
  BUNNY_STORAGE_HOST: Joi.string().optional().allow('').default('storage.bunnycdn.com'),
  // SEC61: the lesson-file pull zone and its token key; together, files are served by signed CDN links.
  // OP141: on production, Bunny Storage without them would fall back to the /media/ route (no course
  // check), so the API refuses to start. Local can run without them.
  BUNNY_STORAGE_CDN_HOST: requiredWithStorageOnProduction('BUNNY_STORAGE_CDN_HOST'),
  BUNNY_STORAGE_TOKEN_KEY: requiredWithStorageOnProduction('BUNNY_STORAGE_TOKEN_KEY'),

  // Outbound SMTP (nodemailer). Used only when RESEND_API_KEY is unset. Note
  // that many cloud hosts block outbound SMTP ports, so Resend is the better
  // production transport — see common/services/mail.service.ts.
  MAIL_MAILER: Joi.string().valid('smtp').default('smtp'),
  MAIL_HOST: Joi.string().optional().allow(''),
  MAIL_PORT: Joi.number().default(587),
  MAIL_USERNAME: Joi.string().optional().allow(''),
  MAIL_PASSWORD: Joi.string().optional().allow(''),
  MAIL_ENCRYPTION: Joi.string().valid('tls', 'ssl').default('tls'),
  MAIL_FROM_ADDRESS: Joi.string().email().optional().allow(''),
  MAIL_NO_REPLY_ADDRESS: Joi.string().email().optional().allow(''),
  MAIL_FROM_NAME: Joi.string().optional().allow('').default('Elevity'),

  // Gmail API transport. With a refresh token (see `npm run gmail:auth`) the
  // app sends as the Google account over HTTPS, which is how mail leaves a host
  // that blocks the SMTP ports. OAuth client: GMAIL_CLIENT_ID/SECRET, or when
  // empty the sign-in GOOGLE_CLIENT_ID/SECRET. The token belongs to that client.
  GMAIL_REFRESH_TOKEN: Joi.string().optional().allow(''),
  GMAIL_CLIENT_ID: Joi.string().optional().allow(''),
  GMAIL_CLIENT_SECRET: Joi.string().optional().allow(''),

  // Resend — an alternative HTTPS transport. Only used when GMAIL_REFRESH_TOKEN
  // is unset; set RESEND_API_KEY and it wins over MAIL_*.
  // RESEND_FROM_EMAIL must be an address on a domain verified in the account.
  RESEND_API_KEY: Joi.string().optional().allow(''),
  RESEND_FROM_EMAIL: Joi.string().email().default('noreply@elevityhub.com'),
  RESEND_WEBHOOK_SECRET: Joi.string().optional().allow(''),

  // Razorpay — Phase 0: optional
  RAZORPAY_KEY_ID: Joi.string().optional().allow(''),
  RAZORPAY_KEY_SECRET: Joi.string().optional().allow(''),
  RAZORPAY_WEBHOOK_SECRET: Joi.string().optional().allow(''),

  // reCAPTCHA v3 on login (shown after repeated failures). Optional: with no
  // secret the captcha is disabled entirely, which is the local-dev default.
  RECAPTCHA_SITE_KEY: Joi.string().optional().allow(''),
  RECAPTCHA_SECRET_KEY: Joi.string().optional().allow(''),
  RECAPTCHA_MIN_SCORE: Joi.number().min(0).max(1).default(0.5),

  // 2FA (DEC-24): "trust this device" length and the self-serve reset wait.
  TOTP_TRUST_DAYS: Joi.number().integer().min(1).max(365).default(30),
  TOTP_RESET_WAIT_HOURS: Joi.number().min(0).max(720).default(24),
  // Session length by role + "Keep me signed in" + device limit (DEC-22, BP-1.4).
  SESSION_DAYS_LEARNER: Joi.number().integer().min(1).max(3650).default(180),
  SESSION_DAYS_ADMIN: Joi.number().integer().min(1).max(3650).default(30),
  SESSION_HOURS_NOT_KEPT: Joi.number().min(1).max(720).default(12),
  SESSION_MAX_DEVICES: Joi.number().integer().min(1).max(50).default(3),
  // Sign-in hardening (DEC-25, BP-1.6). Per-IP limits count failed attempts only.
  RATE_LIMIT_WINDOW_MIN: Joi.number().integer().min(1).max(1440).default(15),
  RATE_LIMIT_IP_CAP: Joi.number().integer().min(1).default(300),
  RATE_LIMIT_SIGNIN_IP_FAILS: Joi.number().integer().min(1).default(20),
  RATE_LIMIT_SIGNIN_PER_EMAIL: Joi.number().integer().min(1).default(10),
  RATE_LIMIT_RESET_IP_FAILS: Joi.number().integer().min(1).default(20),
  RATE_LIMIT_RESET_PER_EMAIL: Joi.number().integer().min(1).default(5),
  RATE_LIMIT_INVITE_IP_FAILS: Joi.number().integer().min(1).default(30),
  RATE_LIMIT_REFRESH_IP: Joi.number().integer().min(1).default(300),
  RATE_LIMIT_VERIFY_IP: Joi.number().integer().min(1).default(120),
  // Test environments only; ignored when NODE_ENV=production.
  RATE_LIMITS_DISABLED: Joi.string().valid('true', 'false', '').optional(),
  NEW_DEVICE_EMAIL_LEARNERS: Joi.string().valid('true', 'false', '').optional(),
  // Workspace status (BP-1.7): data kept after a pause, and where "Choose a plan" goes.
  DATA_RETENTION_DAYS: Joi.number().integer().min(1).max(365).default(30),
  PORTAL_BILLING_URL: Joi.string().uri().optional(),
  // Signed internal calls from the marketing API (BP-2.1, DEC-15): "keyId:secret,keyId2:secret2"
  // (two active for rotation), optional IP allowlist (nginx is the first line), log retention.
  INTERNAL_KEYS_FROM_MARKETING: Joi.string().optional().allow(''),
  // BP-3.7: LMS → marketing signing keys ("id:secret,id:secret"), e.g. the Billing jump.
  INTERNAL_KEYS_TO_MARKETING: Joi.string().optional().allow(''),
  PORTAL_BASE_URL: Joi.string().uri().optional(),
  INTERNAL_ALLOWED_IPS: Joi.string().optional().allow(''),
  INTERNAL_LOG_RETENTION_DAYS: Joi.number().integer().min(1).max(3650).default(90),
  // Where people ask for a reserved workspace name (BP-1.9).
  SUPPORT_EMAIL: Joi.string().email().optional(),

  // Google OAuth — Phase 0: optional
  GOOGLE_CLIENT_ID: Joi.string().optional().allow(''),
  GOOGLE_CLIENT_SECRET: Joi.string().optional().allow(''),

  // App
  APP_BASE_URL: Joi.string().uri().required(),

  // SW1 Single-workspace mode (client copy): the one workspace's name. Set, the API serves only
  // that workspace on one site address, whatever the host; empty = the normal product.
  SINGLE_WORKSPACE: Joi.string().pattern(/^[a-z0-9-]{3,30}$/i).optional().allow(''),
  // The site address people open (learner app at /, admin app at /admin): every emailed link and
  // the Google return address are built on it. Required with SINGLE_WORKSPACE.
  SINGLE_WORKSPACE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .when('SINGLE_WORKSPACE', {
      is: Joi.string().min(1).required(),
      then: Joi.required().messages({ 'any.required': 'SINGLE_WORKSPACE_URL is required when SINGLE_WORKSPACE is set (the site address).' }),
      otherwise: Joi.optional().allow(''),
    }),

  // SW60 The client's name in emails, messages, the authenticator app and the health page
  // (client copy). Empty = ElevityHub, the normal product.
  BRAND_NAME: Joi.string().trim().max(40).pattern(/^[^<>"&]*$/).optional().allow(''),

  // SW17 Sign-in from the client's own app (client copy): the key that app sends to
  // POST /sso/login-link. Empty = off (the normal product). A short key stops the start, so a
  // typing mistake cannot leave SSO off without anyone noticing.
  SSO_API_KEY: Joi.string().min(32).optional().allow('').messages({
    'string.min': 'SSO_API_KEY must be 32 characters or more (leave it empty to switch SSO off).',
  }),
  // How long a person stays signed in after SSO: empty or false = the short session, true = the long one.
  SSO_KEEP_SIGNED_IN: Joi.string().trim().lowercase().valid('true', 'false').optional().allow(''),
  // SW26 Sign-in with the token of the client's own apps (client copy): the key both sides
  // know (the client apps call it enc_key), as text of 16, 24 or 32 characters. Empty = off.
  // Another length stops the start, so a typing mistake cannot leave it off without anyone noticing.
  SSO_ENC_KEY: Joi.string()
    .optional()
    .allow('')
    .custom((value: string, helpers) => ([16, 24, 32].includes(Buffer.byteLength(value.trim(), 'utf8')) ? value : helpers.error('any.invalid')))
    .messages({ 'any.invalid': 'SSO_ENC_KEY must be 16, 24 or 32 characters (leave it empty to switch this sign-in off).' }),
  // SW26 The test page of that sign-in (learner site /sso-test). true = on, and it needs SSO_ENC_KEY
  // and SSO_TEST_CODE too. While on, whoever has the code can sign in as any learner: keep it off on a site in real use.
  SSO_TEST_PAGE: Joi.string().trim().lowercase().valid('true', 'false').optional().allow(''),
  // SW41 The access code of that page (8 characters or more). Empty = the page stays closed: it shows real people.
  SSO_TEST_CODE: Joi.string().trim().min(8).optional().allow(''),

  // Domain the tenant apps are served from, used to build invite and
  // password-reset links: https://<subdomain>.<TENANT_APP_DOMAIN>/...
  // Set 'dev.elevityhub.com' on dev; defaults to production.
  TENANT_APP_DOMAIN: Joi.string().optional().allow('').default('elevityhub.com'),
  SUPER_ADMIN_URL: Joi.string().uri().required(),
});
