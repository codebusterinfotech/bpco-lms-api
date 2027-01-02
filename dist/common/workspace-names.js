"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.schemaNameFor = exports.normaliseName = exports.OFFENSIVE_WORDS = exports.ABUSE_BRANDS = exports.BRAND_NAMES = exports.TECH_RESERVED_NAMES = exports.EXTRA_RESERVED_NAMES = exports.SYSTEM_NAMES = exports.NAME_MAX = exports.NAME_MIN = void 0;
exports.supportEmail = supportEmail;
exports.formatProblem = formatProblem;
exports.checkWorkspaceName = checkWorkspaceName;
exports.NAME_MIN = 3;
exports.NAME_MAX = 30;
exports.SYSTEM_NAMES = [
    'www', 'api', 'app', 'apps', 'admin', 'administrator', 'dashboard', 'accounts', 'account', 'id', 'my',
    'login', 'logout', 'signin', 'signup', 'register', 'auth', 'oauth', 'sso', 'billing', 'portal',
    'manage', 'owner', 'owners',
    'superadmin', 'superapi', 'lmsapi', 'internal', 'learn', 'root', 'system',
    'dev', 'development', 'staging', 'stage', 'test', 'testing', 'qa', 'uat', 'sandbox', 'preview', 'beta', 'alpha',
    'mail', 'email', 'smtp', 'imap', 'pop', 'ftp', 'ssh', 'vpn', 'ns', 'ns1', 'ns2', 'dns', 'mx',
    'cdn', 'static', 'assets', 'files', 'media', 'images', 'uploads', 'download', 'downloads',
    'help', 'support', 'status', 'docs', 'blog', 'news', 'about', 'contact', 'pricing', 'careers', 'legal',
    'privacy', 'terms', 'security', 'abuse', 'noreply', 'no-reply', 'webmaster', 'postmaster', 'hostmaster',
    'acme-validation',
];
exports.EXTRA_RESERVED_NAMES = [
    'demo', 'demos', 'example', 'examples', 'sample', 'samples', 'dummy', 'acme', 'acmecorp', 'acme-corp',
    'foo', 'bar', 'foobar', 'temp', 'tmp', 'trial', 'trials', 'free', 'freetrial', 'free-trial', 'playground',
    'default', 'null', 'undefined', 'localhost', 'test1', 'test2', 'tester',
    'lms', 'hub', 'home', 'index', 'main', 'site', 'web', 'website', 'mobile', 'android', 'ios', 'desktop',
    'user', 'users', 'member', 'members', 'profile', 'settings', 'console', 'panel', 'control', 'team',
    'staff', 'official', 'community', 'forum', 'forums', 'faq', 'guide', 'guides', 'events', 'webinar', 'webinars',
    'press', 'partners', 'partner', 'affiliate', 'affiliates', 'jobs', 'store', 'shop', 'marketplace', 'report',
    'reports', 'analytics',
    'pay', 'payment', 'payments', 'invoice', 'invoices', 'checkout', 'subscribe', 'unsubscribe', 'verify',
    'verification', 'certificate', 'certificates', 'cert', 'certs',
    'signout', 'sign-in', 'sign-up', 'password', 'reset', 'recover', 'recovery', 'trust', 'compliance', 'gdpr',
    'dpdp', 'spam', 'phishing', 'fraud', 'sysadmin', 'superuser', 'moderator', 'saml', 'ldap',
    'webmail', 'autodiscover', 'autoconfig', 'cpanel', 'whm', 'sftp', 'pop3', 'git', 'gitlab', 'jenkins', 'grafana',
    'monitor', 'monitoring', 'metrics', 'logs', 'log', 'track', 'tracking', 'wss', 'socket', 'graphql', 'webhook',
    'webhooks', 'callback', 'proxy', 'gateway', 'origin', 'edge', 'cache', 'backup', 'backups', 'database', 'mysql',
    'postgres', 'redis', 'health', 'uptime', 'img', 'video', 'videos',
];
exports.TECH_RESERVED_NAMES = [
    'send', 'rsend', 'resend', 'bounce', 'bounces', 'dkim', 'dmarc', 'spf', 'mta', 'relay', 'mailer', 'inbound',
    'outbound', 'link', 'links', 'click', 'clicks', 'newsletter', 'marketing', 'sendgrid', 'mailgun', 'ses',
    'calendar', 'drive', 'sites', 'meet', 'groups', 'chat', 'gsuite', 'workspace', 'workspaces',
    'prod', 'production', 'live', 'canary', 'release', 'releases', 'deploy', 'deployment',
    'cloud', 'server', 'servers', 'host', 'hosting', 'node', 'cluster', 'vps', 'nginx', 'docker', 'kubernetes', 'k8s',
    'pm2', 'vault', 'secrets', 'sql', 'pgadmin', 'phpmyadmin', 'adminer', 'prometheus', 'kibana', 'sentry',
    'ssl', 'tls', 'pki', 'ocsp', 'secure', 'ns3', 'ns4', 'dns1', 'dns2', 'www1', 'www2',
    'apis', 'rest', 'sdk', 'swagger', 'openapi',
    'stat', 'stats', 'statistics', 'insights', 'telemetry', 'dashboards', 'data',
    'desec', 'namecheap', 'hostinger', 'digitalocean', 'cloudpanel', 'bunny', 'bunnycdn', 'ntfy', 'github',
    'cloudflare', 'recaptcha', 'captcha',
];
exports.BRAND_NAMES = ['elevity', 'elevityhub', 'elevity-hub', 'codebuster', 'code-buster'];
exports.ABUSE_BRANDS = [
    'google', 'gmail', 'microsoft', 'outlook', 'office', 'amazon', 'aws', 'apple', 'icloud', 'meta', 'facebook',
    'instagram', 'whatsapp', 'youtube', 'netflix', 'linkedin', 'twitter', 'slack', 'zoom', 'teams',
    'razorpay', 'paytm', 'phonepe', 'gpay', 'paypal', 'stripe', 'zoho', 'flipkart', 'myntra', 'swiggy', 'zomato',
    'infosys', 'tcs', 'wipro', 'hcl', 'hdfc', 'icici', 'sbi', 'axis', 'kotak', 'airtel', 'jio', 'vodafone',
    'udemy', 'coursera', 'talentlms', 'moodle',
];
exports.OFFENSIVE_WORDS = [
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
    { word: 'sex', anywhere: false },
    { word: 'randi', anywhere: false },
    { word: 'slut', anywhere: false },
    { word: 'dick', anywhere: false },
];
function supportEmail() {
    return process.env.SUPPORT_EMAIL || 'tech@elevityhub.com';
}
const fail = (name, code, message) => ({ ok: false, name, code, message });
const normaliseName = (raw) => (raw ?? '').trim().toLowerCase();
exports.normaliseName = normaliseName;
function formatProblem(raw) {
    const name = (0, exports.normaliseName)(raw);
    if (name.length < exports.NAME_MIN)
        return fail(name, 'TOO_SHORT', `Use at least ${exports.NAME_MIN} characters.`);
    if (name.length > exports.NAME_MAX)
        return fail(name, 'TOO_LONG', `Use at most ${exports.NAME_MAX} characters.`);
    if (name.includes('_'))
        return fail(name, 'BAD_FORMAT', 'Use only lowercase letters, numbers and hyphens (no underscores).');
    if (!/^[a-z0-9-]+$/.test(name))
        return fail(name, 'BAD_FORMAT', 'Use only lowercase letters, numbers and hyphens.');
    if (name.startsWith('-') || name.endsWith('-'))
        return fail(name, 'BAD_FORMAT', "A hyphen can't be at the start or the end.");
    if (name.includes('--'))
        return fail(name, 'BAD_FORMAT', "Two hyphens can't be next to each other.");
    return { ok: true, name };
}
const schemaNameFor = (name) => `tenant_${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
exports.schemaNameFor = schemaNameFor;
async function checkWorkspaceName(m, raw) {
    const format = formatProblem(raw);
    if (!format.ok)
        return format;
    const { name } = format;
    const [reserved] = await m.query(`SELECT name FROM public.reserved_names
      WHERE name = $1 OR (match_anywhere AND length(name) >= 4 AND position(name in $1) > 0)
      LIMIT 1`, [name]);
    if (reserved) {
        return fail(name, 'RESERVED', `This name is reserved. If you need it, email us at ${supportEmail()}.`);
    }
    const [taken] = await m.query(`SELECT 1 FROM public.tenants WHERE subdomain = $1 OR schema_name = $2 LIMIT 1`, [
        name,
        (0, exports.schemaNameFor)(name),
    ]);
    if (taken)
        return fail(name, 'TAKEN', 'This name is already taken. Try another one.');
    return { ok: true, name };
}
//# sourceMappingURL=workspace-names.js.map