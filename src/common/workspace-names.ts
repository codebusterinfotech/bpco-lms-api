// src/common/workspace-names.ts
//
// Workspace name rules, owned by the LMS (BP-1.9, DEC-14). The reserved lists
// below seed public.reserved_names; the super admin can add brand / abuse
// words later. System words live only here (the address lookup reads them
// from code), so they can't be added or removed at runtime.
import { EntityManager } from 'typeorm';

export const NAME_MIN = 3;
export const NAME_MAX = 30;

/** Addresses the platform itself uses (DEC-1, DEC-14, DEC-19, DEC-31). Never a workspace. */
export const SYSTEM_NAMES = [
  'www', 'api', 'app', 'apps', 'admin', 'administrator', 'dashboard', 'accounts', 'account', 'id', 'my',
  'login', 'logout', 'signin', 'signup', 'register', 'auth', 'oauth', 'sso', 'billing', 'portal',
  'manage', 'owner', 'owners', // look official next to account. (DEC-32)
  'superadmin', 'superapi', 'lmsapi', 'internal', 'learn', 'root', 'system',
  'dev', 'development', 'staging', 'stage', 'test', 'testing', 'qa', 'uat', 'sandbox', 'preview', 'beta', 'alpha',
  'mail', 'email', 'smtp', 'imap', 'pop', 'ftp', 'ssh', 'vpn', 'ns', 'ns1', 'ns2', 'dns', 'mx',
  'cdn', 'static', 'assets', 'files', 'media', 'images', 'uploads', 'download', 'downloads',
  'help', 'support', 'status', 'docs', 'blog', 'news', 'about', 'contact', 'pricing', 'careers', 'legal',
  'privacy', 'terms', 'security', 'abuse', 'noreply', 'no-reply', 'webmaster', 'postmaster', 'hostmaster',
  'acme-validation', // DNS zone delegated to deSEC for the wildcard SSL renewal (08-decisions PARKED-1)
];

/**
 * Reserved for new workspaces only (user 2026-10-30, DEC-44: exact names). Stored as
 * System rows in public.reserved_names by migration 1860000000000, NOT in SYSTEM_NAMES:
 * the tenant middleware treats SYSTEM_NAMES hosts as "not a workspace", which would
 * cut off existing workspaces such as demo.dev.elevityhub.com. Names under 3
 * characters are left out (already refused as too short).
 */
export const EXTRA_RESERVED_NAMES = [
  // demo / test
  'demo', 'demos', 'example', 'examples', 'sample', 'samples', 'dummy', 'acme', 'acmecorp', 'acme-corp',
  'foo', 'bar', 'foobar', 'temp', 'tmp', 'trial', 'trials', 'free', 'freetrial', 'free-trial', 'playground',
  'default', 'null', 'undefined', 'localhost', 'test1', 'test2', 'tester',
  // product / site pages
  'lms', 'hub', 'home', 'index', 'main', 'site', 'web', 'website', 'mobile', 'android', 'ios', 'desktop',
  'user', 'users', 'member', 'members', 'profile', 'settings', 'console', 'panel', 'control', 'team',
  'staff', 'official', 'community', 'forum', 'forums', 'faq', 'guide', 'guides', 'events', 'webinar', 'webinars',
  'press', 'partners', 'partner', 'affiliate', 'affiliates', 'jobs', 'store', 'shop', 'marketplace', 'report',
  'reports', 'analytics',
  // money / certificates
  'pay', 'payment', 'payments', 'invoice', 'invoices', 'checkout', 'subscribe', 'unsubscribe', 'verify',
  'verification', 'certificate', 'certificates', 'cert', 'certs',
  // sign-in / security
  'signout', 'sign-in', 'sign-up', 'password', 'reset', 'recover', 'recovery', 'trust', 'compliance', 'gdpr',
  'dpdp', 'spam', 'phishing', 'fraud', 'sysadmin', 'superuser', 'moderator', 'saml', 'ldap',
  // infra
  'webmail', 'autodiscover', 'autoconfig', 'cpanel', 'whm', 'sftp', 'pop3', 'git', 'gitlab', 'jenkins', 'grafana',
  'monitor', 'monitoring', 'metrics', 'logs', 'log', 'track', 'tracking', 'wss', 'socket', 'graphql', 'webhook',
  'webhooks', 'callback', 'proxy', 'gateway', 'origin', 'edge', 'cache', 'backup', 'backups', 'database', 'mysql',
  'postgres', 'redis', 'health', 'uptime', 'img', 'video', 'videos',
];

/**
 * Same rules as EXTRA_RESERVED_NAMES (user 2026-10-30, DEC-48): technical and third-party
 * names, stored as System rows by migration 1870000000000. `send` and `rsend` are Resend
 * CNAMEs on the domain (DEC-47), so a workspace with those names would never open.
 */
export const TECH_RESERVED_NAMES = [
  // email sending
  'send', 'rsend', 'resend', 'bounce', 'bounces', 'dkim', 'dmarc', 'spf', 'mta', 'relay', 'mailer', 'inbound',
  'outbound', 'link', 'links', 'click', 'clicks', 'newsletter', 'marketing', 'sendgrid', 'mailgun', 'ses',
  // Google Workspace addresses
  'calendar', 'drive', 'sites', 'meet', 'groups', 'chat', 'gsuite', 'workspace', 'workspaces',
  // environments / deploys
  'prod', 'production', 'live', 'canary', 'release', 'releases', 'deploy', 'deployment',
  // servers / tools
  'cloud', 'server', 'servers', 'host', 'hosting', 'node', 'cluster', 'vps', 'nginx', 'docker', 'kubernetes', 'k8s',
  'pm2', 'vault', 'secrets', 'sql', 'pgadmin', 'phpmyadmin', 'adminer', 'prometheus', 'kibana', 'sentry',
  'ssl', 'tls', 'pki', 'ocsp', 'secure', 'ns3', 'ns4', 'dns1', 'dns2', 'www1', 'www2',
  'apis', 'rest', 'sdk', 'swagger', 'openapi',
  // stats / reporting
  'stat', 'stats', 'statistics', 'insights', 'telemetry', 'dashboards', 'data',
  // services we use
  'desec', 'namecheap', 'hostinger', 'digitalocean', 'cloudpanel', 'bunny', 'bunnycdn', 'ntfy', 'github',
  'cloudflare', 'recaptcha', 'captcha',
];

/** Our own names (DEC-14). */
export const BRAND_NAMES = ['elevity', 'elevityhub', 'elevity-hub', 'codebuster', 'code-buster'];

/** Famous brands, to stop look-alike workspaces (DEC-14). Exact name. */
export const ABUSE_BRANDS = [
  'google', 'gmail', 'microsoft', 'outlook', 'office', 'amazon', 'aws', 'apple', 'icloud', 'meta', 'facebook',
  'instagram', 'whatsapp', 'youtube', 'netflix', 'linkedin', 'twitter', 'slack', 'zoom', 'teams',
  'razorpay', 'paytm', 'phonepe', 'gpay', 'paypal', 'stripe', 'zoho', 'flipkart', 'myntra', 'swiggy', 'zomato',
  'infosys', 'tcs', 'wipro', 'hcl', 'hdfc', 'icici', 'sbi', 'axis', 'kotak', 'airtel', 'jio', 'vodafone',
  'udemy', 'coursera', 'talentlms', 'moodle',
];

/** Offensive words. `anywhere` = also blocked inside a longer name (4+ letters, safe as a part; DEC-14 Q1 a). */
export const OFFENSIVE_WORDS: Array<{ word: string; anywhere: boolean }> = [
  { word: 'fuck', anywhere: true },
  { word: 'shit', anywhere: true },
  { word: 'bitch', anywhere: true },
  { word: 'cunt', anywhere: true },
  { word: 'porn', anywhere: true },
  { word: 'whore', anywhere: true },
  { word: 'bastard', anywhere: true },
  { word: 'asshole', anywhere: true },
  { word: 'chutiya', anywhere: true },
  { word: 'madarchod', anywhere: true },
  { word: 'behenchod', anywhere: true },
  { word: 'bhenchod', anywhere: true },
  { word: 'bhosdi', anywhere: true },
  // Exact only: these also sit inside normal words (e.g. "grandiose", "sussex").
  { word: 'sex', anywhere: false },
  { word: 'randi', anywhere: false },
  { word: 'slut', anywhere: false },
  { word: 'dick', anywhere: false },
];

/** Where people ask for a reserved name (setting). */
export function supportEmail(): string {
  return process.env.SUPPORT_EMAIL || 'tech@elevityhub.com';
}

export type NameProblem = 'TOO_SHORT' | 'TOO_LONG' | 'BAD_FORMAT' | 'RESERVED' | 'TAKEN';
export type NameCheck = { ok: true; name: string } | { ok: false; name: string; code: NameProblem; message: string };

const fail = (name: string, code: NameProblem, message: string): NameCheck => ({ ok: false, name, code, message });

/** Lower-cased, trimmed form a name is checked and stored in. */
export const normaliseName = (raw: string) => (raw ?? '').trim().toLowerCase();

/** Format only (no database): what the portal will copy for instant feedback. */
export function formatProblem(raw: string): NameCheck {
  const name = normaliseName(raw);
  if (name.length < NAME_MIN) return fail(name, 'TOO_SHORT', `Use at least ${NAME_MIN} characters.`);
  if (name.length > NAME_MAX) return fail(name, 'TOO_LONG', `Use at most ${NAME_MAX} characters.`);
  if (name.includes('_')) return fail(name, 'BAD_FORMAT', 'Use only lowercase letters, numbers and hyphens (no underscores).');
  if (!/^[a-z0-9-]+$/.test(name)) return fail(name, 'BAD_FORMAT', 'Use only lowercase letters, numbers and hyphens.');
  if (name.startsWith('-') || name.endsWith('-')) return fail(name, 'BAD_FORMAT', "A hyphen can't be at the start or the end.");
  if (name.includes('--')) return fail(name, 'BAD_FORMAT', "Two hyphens can't be next to each other.");
  return { ok: true, name };
}

/** Postgres schema name for a workspace name (hyphens → underscores). */
export const schemaNameFor = (name: string) => `tenant_${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

/**
 * Full check (DEC-14): format, reserved list (exact, or anywhere for flagged
 * offensive words), and taken (any workspace incl. deleted, or the same schema).
 */
export async function checkWorkspaceName(m: EntityManager, raw: string): Promise<NameCheck> {
  const format = formatProblem(raw);
  if (!format.ok) return format;
  const { name } = format;
  const [reserved] = await m.query(
    `SELECT name FROM public.reserved_names
      WHERE name = $1 OR (match_anywhere AND length(name) >= 4 AND position(name in $1) > 0)
      LIMIT 1`,
    [name],
  );
  if (reserved) {
    return fail(name, 'RESERVED', `This name is reserved. If you need it, email us at ${supportEmail()}.`);
  }
  const [taken] = await m.query(`SELECT 1 FROM public.tenants WHERE subdomain = $1 OR schema_name = $2 LIMIT 1`, [
    name,
    schemaNameFor(name),
  ]);
  if (taken) return fail(name, 'TAKEN', 'This name is already taken. Try another one.');
  return { ok: true, name };
}
