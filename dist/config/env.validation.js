"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.envValidationSchema = void 0;
const Joi = __importStar(require("joi"));
const requiredWithStorageOnProduction = (name) => {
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
exports.envValidationSchema = Joi.object({
    NODE_ENV: Joi.string()
        .valid('development', 'staging', 'production')
        .default('development'),
    PORT: Joi.number().default(3000),
    DATABASE_HOST: Joi.string().required(),
    DATABASE_PORT: Joi.number().default(5432),
    DATABASE_USER: Joi.string().required(),
    DATABASE_PASSWORD: Joi.string().required(),
    DATABASE_NAME: Joi.string().required(),
    DATABASE_SSL: Joi.boolean().default(false),
    REDIS_HOST: Joi.string().required(),
    REDIS_PORT: Joi.number().default(6379),
    REDIS_PASSWORD: Joi.string().allow('').default(''),
    JWT_ACCESS_SECRET: Joi.string().min(32).required(),
    JWT_ACCESS_TTL: Joi.string().default('1h'),
    JWT_REFRESH_SECRET: Joi.string().min(32).required(),
    JWT_REFRESH_TTL: Joi.string().default('90d'),
    EMAIL_ENCRYPTION_KEY: Joi.string().length(64).hex().required(),
    EMAIL_HASH_KEY: Joi.string().min(32).required(),
    COOKIE_SECRET: Joi.string().min(32).required(),
    COOKIE_DOMAIN: Joi.string().required(),
    SPACES_ENDPOINT: Joi.string().optional().allow(''),
    SPACES_REGION: Joi.string().optional().allow(''),
    SPACES_BUCKET: Joi.string().optional().allow(''),
    SPACES_ACCESS_KEY: Joi.string().optional().allow(''),
    SPACES_SECRET_KEY: Joi.string().optional().allow(''),
    BUNNY_STREAM_LIBRARY_ID: Joi.string().optional().allow(''),
    BUNNY_STREAM_API_KEY: Joi.string().optional().allow(''),
    BUNNY_STREAM_CDN_HOSTNAME: Joi.string().optional().allow(''),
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
    BUNNY_STORAGE_ZONE: Joi.string().optional().allow(''),
    BUNNY_STORAGE_KEY: Joi.string().optional().allow(''),
    BUNNY_STORAGE_HOST: Joi.string().optional().allow('').default('storage.bunnycdn.com'),
    BUNNY_STORAGE_CDN_HOST: requiredWithStorageOnProduction('BUNNY_STORAGE_CDN_HOST'),
    BUNNY_STORAGE_TOKEN_KEY: requiredWithStorageOnProduction('BUNNY_STORAGE_TOKEN_KEY'),
    MAIL_MAILER: Joi.string().valid('smtp').default('smtp'),
    MAIL_HOST: Joi.string().optional().allow(''),
    MAIL_PORT: Joi.number().default(587),
    MAIL_USERNAME: Joi.string().optional().allow(''),
    MAIL_PASSWORD: Joi.string().optional().allow(''),
    MAIL_ENCRYPTION: Joi.string().valid('tls', 'ssl').default('tls'),
    MAIL_FROM_ADDRESS: Joi.string().email().optional().allow(''),
    MAIL_NO_REPLY_ADDRESS: Joi.string().email().optional().allow(''),
    MAIL_FROM_NAME: Joi.string().optional().allow('').default('Elevity'),
    GMAIL_REFRESH_TOKEN: Joi.string().optional().allow(''),
    GMAIL_CLIENT_ID: Joi.string().optional().allow(''),
    GMAIL_CLIENT_SECRET: Joi.string().optional().allow(''),
    RESEND_API_KEY: Joi.string().optional().allow(''),
    RESEND_FROM_EMAIL: Joi.string().email().default('noreply@elevityhub.com'),
    RESEND_WEBHOOK_SECRET: Joi.string().optional().allow(''),
    RAZORPAY_KEY_ID: Joi.string().optional().allow(''),
    RAZORPAY_KEY_SECRET: Joi.string().optional().allow(''),
    RAZORPAY_WEBHOOK_SECRET: Joi.string().optional().allow(''),
    RECAPTCHA_SITE_KEY: Joi.string().optional().allow(''),
    RECAPTCHA_SECRET_KEY: Joi.string().optional().allow(''),
    RECAPTCHA_MIN_SCORE: Joi.number().min(0).max(1).default(0.5),
    TOTP_TRUST_DAYS: Joi.number().integer().min(1).max(365).default(30),
    TOTP_RESET_WAIT_HOURS: Joi.number().min(0).max(720).default(24),
    SESSION_DAYS_LEARNER: Joi.number().integer().min(1).max(3650).default(180),
    SESSION_DAYS_ADMIN: Joi.number().integer().min(1).max(3650).default(30),
    SESSION_HOURS_NOT_KEPT: Joi.number().min(1).max(720).default(12),
    SESSION_MAX_DEVICES: Joi.number().integer().min(1).max(50).default(3),
    RATE_LIMIT_WINDOW_MIN: Joi.number().integer().min(1).max(1440).default(15),
    RATE_LIMIT_IP_CAP: Joi.number().integer().min(1).default(300),
    RATE_LIMIT_SIGNIN_IP_FAILS: Joi.number().integer().min(1).default(20),
    RATE_LIMIT_SIGNIN_PER_EMAIL: Joi.number().integer().min(1).default(10),
    RATE_LIMIT_RESET_IP_FAILS: Joi.number().integer().min(1).default(20),
    RATE_LIMIT_RESET_PER_EMAIL: Joi.number().integer().min(1).default(5),
    RATE_LIMIT_INVITE_IP_FAILS: Joi.number().integer().min(1).default(30),
    RATE_LIMIT_REFRESH_IP: Joi.number().integer().min(1).default(300),
    RATE_LIMIT_VERIFY_IP: Joi.number().integer().min(1).default(120),
    RATE_LIMITS_DISABLED: Joi.string().valid('true', 'false', '').optional(),
    NEW_DEVICE_EMAIL_LEARNERS: Joi.string().valid('true', 'false', '').optional(),
    DATA_RETENTION_DAYS: Joi.number().integer().min(1).max(365).default(30),
    PORTAL_BILLING_URL: Joi.string().uri().optional(),
    INTERNAL_KEYS_FROM_MARKETING: Joi.string().optional().allow(''),
    INTERNAL_KEYS_TO_MARKETING: Joi.string().optional().allow(''),
    PORTAL_BASE_URL: Joi.string().uri().optional(),
    INTERNAL_ALLOWED_IPS: Joi.string().optional().allow(''),
    INTERNAL_LOG_RETENTION_DAYS: Joi.number().integer().min(1).max(3650).default(90),
    SUPPORT_EMAIL: Joi.string().email().optional(),
    GOOGLE_CLIENT_ID: Joi.string().optional().allow(''),
    GOOGLE_CLIENT_SECRET: Joi.string().optional().allow(''),
    APP_BASE_URL: Joi.string().uri().required(),
    SINGLE_WORKSPACE: Joi.string().pattern(/^[a-z0-9-]{3,30}$/i).optional().allow(''),
    SINGLE_WORKSPACE_URL: Joi.string()
        .uri({ scheme: ['http', 'https'] })
        .when('SINGLE_WORKSPACE', {
        is: Joi.string().min(1).required(),
        then: Joi.required().messages({ 'any.required': 'SINGLE_WORKSPACE_URL is required when SINGLE_WORKSPACE is set (the site address).' }),
        otherwise: Joi.optional().allow(''),
    }),
    BRAND_NAME: Joi.string().trim().max(40).pattern(/^[^<>"&]*$/).optional().allow(''),
    SSO_API_KEY: Joi.string().min(32).optional().allow('').messages({
        'string.min': 'SSO_API_KEY must be 32 characters or more (leave it empty to switch SSO off).',
    }),
    SSO_KEEP_SIGNED_IN: Joi.string().trim().lowercase().valid('true', 'false').optional().allow(''),
    SSO_ENC_KEY: Joi.string()
        .optional()
        .allow('')
        .custom((value, helpers) => ([16, 24, 32].includes(Buffer.byteLength(value.trim(), 'utf8')) ? value : helpers.error('any.invalid')))
        .messages({ 'any.invalid': 'SSO_ENC_KEY must be 16, 24 or 32 characters (leave it empty to switch this sign-in off).' }),
    SSO_TEST_PAGE: Joi.string().trim().lowercase().valid('true', 'false').optional().allow(''),
    SSO_TEST_CODE: Joi.string().trim().min(8).optional().allow(''),
    TENANT_APP_DOMAIN: Joi.string().optional().allow('').default('elevityhub.com'),
    SUPER_ADMIN_URL: Joi.string().uri().required(),
});
//# sourceMappingURL=env.validation.js.map