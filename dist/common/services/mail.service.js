"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var MailService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.MailService = void 0;
exports.gmailClient = gmailClient;
const common_1 = require("@nestjs/common");
const nodemailer_1 = require("nodemailer");
const resend_1 = require("resend");
const email_crypto_1 = require("../crypto/email-crypto");
const brand_1 = require("../brand");
const SMTP_TIMEOUT_MS = 10_000;
function gmailClient(env = process.env) {
    const own = env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET;
    const id = own ? env.GMAIL_CLIENT_ID : env.GOOGLE_CLIENT_ID;
    const secret = own ? env.GMAIL_CLIENT_SECRET : env.GOOGLE_CLIENT_SECRET;
    return id && secret ? { id, secret } : null;
}
function branded(msg) {
    if (!(0, brand_1.brandName)())
        return msg;
    const html = msg.html?.replace(/Elevity<span[^>]*>Hub<\/span>/g, 'ElevityHub');
    return { ...msg, subject: (0, brand_1.brandText)(msg.subject), text: (0, brand_1.brandText)(msg.text), html: html && (0, brand_1.brandText)(html) };
}
let MailService = MailService_1 = class MailService {
    logger = new common_1.Logger(MailService_1.name);
    transporter = null;
    initialised = false;
    resendClient = null;
    resendInitialised = false;
    gmailToken = null;
    gmailConfigured() {
        return !!(process.env.GMAIL_REFRESH_TOKEN && gmailClient());
    }
    async gmailAccessToken() {
        if (this.gmailToken && Date.now() < this.gmailToken.expiresAt) {
            return this.gmailToken.value;
        }
        const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: gmailClient().id,
                client_secret: gmailClient().secret,
                refresh_token: process.env.GMAIL_REFRESH_TOKEN,
                grant_type: 'refresh_token',
            }),
        });
        const body = (await res.json());
        if (!res.ok || !body.access_token) {
            throw new Error(`Gmail token refresh failed (${res.status}): ${body.error ?? ''} ${body.error_description ?? ''}`.trim());
        }
        this.gmailToken = {
            value: body.access_token,
            expiresAt: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000,
        };
        return body.access_token;
    }
    resend() {
        if (this.resendInitialised)
            return this.resendClient;
        this.resendInitialised = true;
        const key = process.env.RESEND_API_KEY;
        if (!key)
            return null;
        this.resendClient = new resend_1.Resend(key);
        this.logger.log(`Resend HTTP API ready as ${this.from(false)}`);
        return this.resendClient;
    }
    transport() {
        if (this.initialised)
            return this.transporter;
        this.initialised = true;
        const host = process.env.MAIL_HOST;
        const user = process.env.MAIL_USERNAME;
        const pass = process.env.MAIL_PASSWORD;
        if (!host || !user || !pass) {
            this.logger.warn('MAIL_HOST / MAIL_USERNAME / MAIL_PASSWORD not set — emails will be logged, not sent.');
            return null;
        }
        const port = Number(process.env.MAIL_PORT ?? 587);
        const secure = (process.env.MAIL_ENCRYPTION ?? 'tls').toLowerCase() === 'ssl' || port === 465;
        this.transporter = (0, nodemailer_1.createTransport)({
            host,
            port,
            secure,
            auth: { user, pass },
            connectionTimeout: SMTP_TIMEOUT_MS,
            greetingTimeout: SMTP_TIMEOUT_MS,
            socketTimeout: SMTP_TIMEOUT_MS,
        });
        this.logger.log(`SMTP ready: ${host}:${port} (${secure ? 'ssl' : 'starttls'}) as ${user}`);
        return this.transporter;
    }
    get enabled() {
        return this.provider !== 'none';
    }
    get provider() {
        if (this.gmailConfigured())
            return 'gmail';
        if (this.resend())
            return 'resend';
        return this.transport() ? 'smtp' : 'none';
    }
    async verify() {
        const startedAt = Date.now();
        if (this.gmailConfigured()) {
            try {
                await this.gmailAccessToken();
                return { ok: true, ms: Date.now() - startedAt };
            }
            catch (err) {
                const e = err;
                return { ok: false, ms: Date.now() - startedAt, code: e.code ?? 'GMAIL_AUTH', message: e.message };
            }
        }
        const resend = this.resend();
        if (resend) {
            try {
                const res = await resend.domains.list();
                return res.error
                    ? { ok: false, ms: Date.now() - startedAt, code: res.error.name, message: res.error.message }
                    : { ok: true, ms: Date.now() - startedAt };
            }
            catch (err) {
                const e = err;
                return { ok: false, ms: Date.now() - startedAt, code: e.code ?? 'NETWORK', message: e.message };
            }
        }
        const transport = this.transport();
        if (!transport) {
            return { ok: false, ms: 0, code: 'DISABLED', message: 'No RESEND_API_KEY and no MAIL_* credentials.' };
        }
        try {
            await transport.verify();
            return { ok: true, ms: Date.now() - startedAt };
        }
        catch (err) {
            const e = err;
            return { ok: false, ms: Date.now() - startedAt, code: e.code, message: e.message };
        }
    }
    async send(message) {
        const msg = branded(message);
        const to = (0, email_crypto_1.maskEmail)(msg.to);
        if (/\.invalid\s*$/i.test(msg.to))
            return false;
        if (this.gmailConfigured())
            return this.sendViaGmail(msg, to);
        const resend = this.resend();
        if (resend)
            return this.sendViaResend(resend, msg, to);
        const transport = this.transport();
        if (!transport) {
            const body = process.env.NODE_ENV === 'production' ? '(text not logged on production)' : msg.text;
            this.logger.log(`[email stub] ${to} — ${msg.subject}: ${body}`);
            return false;
        }
        const from = this.from(msg.noReply);
        this.logger.debug(`→ sending "${msg.subject}" to ${to} from ${from}`);
        const startedAt = Date.now();
        try {
            const info = await transport.sendMail({
                from,
                to: msg.to,
                subject: msg.subject,
                text: msg.text,
                html: msg.html ?? `<pre>${escapeHtml(msg.text)}</pre>`,
            });
            this.logger.log(`Sent "${msg.subject}" to ${to} in ${Date.now() - startedAt}ms (${info.messageId})`);
            this.logger.debug(`   SMTP response: ${info.response}`);
            return true;
        }
        catch (err) {
            const e = err;
            this.logger.error(`Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
                `[${e.code ?? 'no-code'}${e.command ? ' @ ' + e.command : ''}]: ${e.message}`);
            return false;
        }
    }
    async sendViaGmail(msg, to) {
        const from = this.from(msg.noReply);
        this.logger.debug(`→ sending "${msg.subject}" to ${to} from ${from} (gmail api)`);
        const startedAt = Date.now();
        try {
            const token = await this.gmailAccessToken();
            const raw = Buffer.from(this.buildMime(from, msg)).toString('base64url');
            const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ raw }),
            });
            const body = (await res.json());
            if (!res.ok) {
                this.logger.error(`Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
                    `[gmail/${res.status}${body.error?.status ? ' ' + body.error.status : ''}]: ` +
                    `${body.error?.message ?? 'unknown error'}`);
                return false;
            }
            this.logger.log(`Sent "${msg.subject}" to ${to} in ${Date.now() - startedAt}ms (${body.id})`);
            return true;
        }
        catch (err) {
            const e = err;
            this.logger.error(`Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
                `[gmail/network]: ${e.message}`);
            return false;
        }
    }
    buildMime(from, msg) {
        const boundary = `elevity_${Date.now().toString(36)}`;
        const html = msg.html ?? `<pre>${escapeHtml(msg.text)}</pre>`;
        return [
            `From: ${from}`,
            `To: ${msg.to}`,
            `Subject: ${encodeHeader(msg.subject)}`,
            'MIME-Version: 1.0',
            `Content-Type: multipart/alternative; boundary="${boundary}"`,
            '',
            `--${boundary}`,
            'Content-Type: text/plain; charset="UTF-8"',
            'Content-Transfer-Encoding: base64',
            '',
            Buffer.from(msg.text, 'utf8').toString('base64'),
            '',
            `--${boundary}`,
            'Content-Type: text/html; charset="UTF-8"',
            'Content-Transfer-Encoding: base64',
            '',
            Buffer.from(html, 'utf8').toString('base64'),
            '',
            `--${boundary}--`,
            '',
        ].join('\r\n');
    }
    async sendViaResend(client, msg, to) {
        const from = this.from(msg.noReply);
        this.logger.debug(`→ sending "${msg.subject}" to ${to} from ${from} (resend)`);
        const startedAt = Date.now();
        try {
            const { data, error } = await client.emails.send({
                from,
                to: msg.to,
                subject: msg.subject,
                text: msg.text,
                html: msg.html ?? `<pre>${escapeHtml(msg.text)}</pre>`,
            });
            if (error) {
                this.logger.error(`Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
                    `[resend/${error.name}]: ${error.message}`);
                return false;
            }
            this.logger.log(`Sent "${msg.subject}" to ${to} in ${Date.now() - startedAt}ms (${data?.id})`);
            return true;
        }
        catch (err) {
            const e = err;
            this.logger.error(`Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
                `[resend/network]: ${e.message}`);
            return false;
        }
    }
    from(noReply) {
        const productAddress = 'noreply@elevityhub.com';
        const resendFrom = process.env.RESEND_FROM_EMAIL;
        const address = (this.resendClient && !((0, brand_1.brandName)() && resendFrom === productAddress) ? resendFrom : undefined) ||
            (noReply ? process.env.MAIL_NO_REPLY_ADDRESS : undefined) ||
            process.env.MAIL_FROM_ADDRESS ||
            process.env.MAIL_USERNAME ||
            ((0, brand_1.brandName)() && URL.canParse(process.env.SINGLE_WORKSPACE_URL ?? '')
                ? `noreply@${new URL(process.env.SINGLE_WORKSPACE_URL).hostname}`
                : undefined) ||
            productAddress;
        const chosen = process.env.MAIL_FROM_NAME;
        const name = !chosen || /elevity/i.test(chosen) ? ((0, brand_1.brandName)() ?? chosen) : chosen;
        return name ? `"${name}" <${address}>` : address;
    }
    async onModuleDestroy() {
        this.transporter?.close();
    }
};
exports.MailService = MailService;
exports.MailService = MailService = MailService_1 = __decorate([
    (0, common_1.Injectable)()
], MailService);
function encodeHeader(value) {
    const isAscii = [...value].every((ch) => ch.charCodeAt(0) < 128);
    return isAscii
        ? value
        : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}
function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
//# sourceMappingURL=mail.service.js.map