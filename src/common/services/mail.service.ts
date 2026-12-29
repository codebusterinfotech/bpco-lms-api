// src/common/services/mail.service.ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { maskEmail } from '../crypto/email-crypto';
import { brandName, brandText } from '../brand';

/** Cap on every SMTP phase — connect, greeting, and socket idle. */
const SMTP_TIMEOUT_MS = 10_000;

export interface MailMessage {
  to: string;
  subject: string;
  /** Plain-text body. Always sent — some clients never render the HTML part. */
  text: string;
  /** Optional HTML part. Falls back to <pre>-wrapped text when omitted. */
  html?: string;
  /** Send from the no-reply address instead of the default sender. */
  noReply?: boolean;
}

/**
 * Delivery for the handful of transactional mails the app sends: password-reset
 * links, password-change OTPs and user invites.
 *
 * Three transports, picked in this order:
 *
 *   1. Gmail API (GMAIL_REFRESH_TOKEN + the Gmail OAuth client, see gmailClient()) — sends as the
 *      Google account over HTTPS on :443. This is how mail gets out of a host
 *      that blocks SMTP: same mailbox and same From address as the MAIL_*
 *      config below, just a different wire protocol.
 *   2. Resend (RESEND_API_KEY) — an HTTPS API on :443.
 *   3. SMTP (MAIL_HOST/MAIL_USERNAME/MAIL_PASSWORD) — nodemailer.
 *
 * The reason the HTTPS transports exist at all: most cloud hosts (DigitalOcean,
 * and AWS/Azure for :25) block outbound SMTP by default, so nodemailer times out
 * on the TCP connect while the very same credentials work from a laptop.
 *
 * With neither configured every send falls back to the log stub, so local dev
 * keeps working without credentials and the link/OTP stays visible in the log.
 *
 * Sends never throw into the request path. A reset that was written to the DB
 * must still return 200 even if the SMTP hop fails; the failure is logged at
 * error level with the recipient masked. `send()` returns whether the message
 * actually left the box so a caller can report that honestly to the operator
 * instead of implying success.
 */
/**
 * OAuth client for Gmail sending: GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET when set,
 * else the sign-in client (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Separate
 * settings let sign-in move to another Google client without breaking mail,
 * because a Gmail refresh token belongs to one client (BP-2.4 follow-up).
 */
export function gmailClient(env: NodeJS.ProcessEnv = process.env): { id: string; secret: string } | null {
  const own = env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET;
  const id = own ? env.GMAIL_CLIENT_ID : env.GOOGLE_CLIENT_ID;
  const secret = own ? env.GMAIL_CLIENT_SECRET : env.GOOGLE_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

/** SW60: the mail with the client's name in place of ElevityHub (the header writes it in two colours). */
function branded(msg: MailMessage): MailMessage {
  if (!brandName()) return msg;
  const html = msg.html?.replace(/Elevity<span[^>]*>Hub<\/span>/g, 'ElevityHub');
  return { ...msg, subject: brandText(msg.subject), text: brandText(msg.text), html: html && brandText(html) };
}

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private initialised = false;
  private resendClient: Resend | null = null;
  private resendInitialised = false;
  /** Cached Gmail access token; refreshed a minute before it lapses. */
  private gmailToken: { value: string; expiresAt: number } | null = null;

  /** True when a Gmail refresh token and an OAuth client are both configured. */
  private gmailConfigured(): boolean {
    return !!(process.env.GMAIL_REFRESH_TOKEN && gmailClient());
  }

  /**
   * Exchange the long-lived refresh token for an access token, reusing the
   * cached one until it is nearly expired. The OAuth client is gmailClient():
   * its own GMAIL_CLIENT_* or, when unset, the sign-in client. The refresh token
   * only works with the client it was issued for (`npm run gmail:auth`).
   */
  private async gmailAccessToken(): Promise<string> {
    if (this.gmailToken && Date.now() < this.gmailToken.expiresAt) {
      return this.gmailToken.value;
    }
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: gmailClient()!.id,
        client_secret: gmailClient()!.secret,
        refresh_token: process.env.GMAIL_REFRESH_TOKEN!,
        grant_type: 'refresh_token',
      }),
    });
    const body = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !body.access_token) {
      throw new Error(
        `Gmail token refresh failed (${res.status}): ${body.error ?? ''} ${body.error_description ?? ''}`.trim(),
      );
    }
    this.gmailToken = {
      value: body.access_token,
      expiresAt: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000,
    };
    return body.access_token;
  }

  /** Built once, lazily. Null when RESEND_API_KEY is unset. */
  private resend(): Resend | null {
    if (this.resendInitialised) return this.resendClient;
    this.resendInitialised = true;
    const key = process.env.RESEND_API_KEY;
    if (!key) return null;
    this.resendClient = new Resend(key);
    this.logger.log(`Resend HTTP API ready as ${this.from(false)}`);
    return this.resendClient;
  }

  /** Built once, lazily — nothing connects at boot. */
  private transport(): Transporter | null {
    if (this.initialised) return this.transporter;
    this.initialised = true;

    const host = process.env.MAIL_HOST;
    const user = process.env.MAIL_USERNAME;
    const pass = process.env.MAIL_PASSWORD;
    if (!host || !user || !pass) {
      this.logger.warn(
        'MAIL_HOST / MAIL_USERNAME / MAIL_PASSWORD not set — emails will be logged, not sent.',
      );
      return null;
    }

    const port = Number(process.env.MAIL_PORT ?? 587);
    // 465 is implicit TLS; 587 opens plaintext and upgrades via STARTTLS.
    const secure = (process.env.MAIL_ENCRYPTION ?? 'tls').toLowerCase() === 'ssl' || port === 465;

    this.transporter = createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      // Without these nodemailer waits ~10 min on a blocked outbound port,
      // which turns one invite into a gateway timeout upstream.
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
    });
    this.logger.log(`SMTP ready: ${host}:${port} (${secure ? 'ssl' : 'starttls'}) as ${user}`);
    return this.transporter;
  }

  /** True when a transport is configured — mail will actually leave the box. */
  get enabled(): boolean {
    return this.provider !== 'none';
  }

  /** Which transport a send would use right now. */
  get provider(): 'gmail' | 'resend' | 'smtp' | 'none' {
    if (this.gmailConfigured()) return 'gmail';
    if (this.resend()) return 'resend';
    return this.transport() ? 'smtp' : 'none';
  }

  /**
   * Open a connection and authenticate without sending anything. Returns the
   * nodemailer error code (ETIMEDOUT, ECONNECTION, EAUTH, …) rather than
   * throwing, so callers can report which phase failed.
   */
  async verify(): Promise<{ ok: boolean; ms: number; code?: string; message?: string }> {
    const startedAt = Date.now();

    if (this.gmailConfigured()) {
      try {
        await this.gmailAccessToken();
        return { ok: true, ms: Date.now() - startedAt };
      } catch (err) {
        const e = err as Error & { code?: string };
        return { ok: false, ms: Date.now() - startedAt, code: e.code ?? 'GMAIL_AUTH', message: e.message };
      }
    }

    const resend = this.resend();
    if (resend) {
      // Cheapest authenticated call — proves the key works over :443.
      try {
        const res = await resend.domains.list();
        return res.error
          ? { ok: false, ms: Date.now() - startedAt, code: res.error.name, message: res.error.message }
          : { ok: true, ms: Date.now() - startedAt };
      } catch (err) {
        // Couldn't reach api.resend.com at all (DNS, proxy, egress rules).
        const e = err as Error & { code?: string };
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
    } catch (err) {
      const e = err as Error & { code?: string };
      return { ok: false, ms: Date.now() - startedAt, code: e.code, message: e.message };
    }
  }

  /** @returns true when the provider accepted the message; false when stubbed or failed. */
  async send(message: MailMessage): Promise<boolean> {
    const msg = branded(message); // SW60
    const to = maskEmail(msg.to);

    // SW31: an address that can never exist (people imported without an email, SSO test people).
    if (/\.invalid\s*$/i.test(msg.to)) return false;

    if (this.gmailConfigured()) return this.sendViaGmail(msg, to);

    const resend = this.resend();
    if (resend) return this.sendViaResend(resend, msg, to);

    const transport = this.transport();
    if (!transport) {
      // SEC93 (L7): on production the text is never logged (invite and reset links hold tokens); locally it is the only way to see them.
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
      this.logger.log(
        `Sent "${msg.subject}" to ${to} in ${Date.now() - startedAt}ms (${info.messageId})`,
      );
      this.logger.debug(`   SMTP response: ${info.response}`);
      return true;
    } catch (err) {
      // Deliberately swallowed: the caller has already committed its side of the
      // work (token row, OTP in Redis) and must not 500 because SMTP is down.
      const e = err as Error & { code?: string; command?: string };
      this.logger.error(
        `Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
          `[${e.code ?? 'no-code'}${e.command ? ' @ ' + e.command : ''}]: ${e.message}`,
      );
      return false;
    }
  }

  /**
   * Send through the Gmail REST API. Mail leaves as the authenticated Google
   * account, so the From address must be that account (or one of its verified
   * aliases) — which is exactly what MAIL_FROM_ADDRESS already is.
   */
  private async sendViaGmail(msg: MailMessage, to: string): Promise<boolean> {
    const from = this.from(msg.noReply);
    this.logger.debug(`→ sending "${msg.subject}" to ${to} from ${from} (gmail api)`);
    const startedAt = Date.now();
    try {
      const token = await this.gmailAccessToken();
      const raw = Buffer.from(this.buildMime(from, msg)).toString('base64url');
      const res = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
        },
      );
      const body = (await res.json()) as { id?: string; error?: { message?: string; status?: string } };
      if (!res.ok) {
        this.logger.error(
          `Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
            `[gmail/${res.status}${body.error?.status ? ' ' + body.error.status : ''}]: ` +
            `${body.error?.message ?? 'unknown error'}`,
        );
        return false;
      }
      this.logger.log(`Sent "${msg.subject}" to ${to} in ${Date.now() - startedAt}ms (${body.id})`);
      return true;
    } catch (err) {
      const e = err as Error;
      this.logger.error(
        `Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
          `[gmail/network]: ${e.message}`,
      );
      return false;
    }
  }

  /**
   * RFC 2822 message with both parts, which is what nodemailer builds for the
   * SMTP path — kept identical so the two transports deliver the same mail.
   */
  private buildMime(from: string, msg: MailMessage): string {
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

  /**
   * Resend's SDK reports failures in `error` rather than throwing, so this
   * mirrors the SMTP branch: log the reason, return false, never throw into the
   * request path.
   */
  private async sendViaResend(client: Resend, msg: MailMessage, to: string): Promise<boolean> {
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
        this.logger.error(
          `Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
            `[resend/${error.name}]: ${error.message}`,
        );
        return false;
      }
      this.logger.log(
        `Sent "${msg.subject}" to ${to} in ${Date.now() - startedAt}ms (${data?.id})`,
      );
      return true;
    } catch (err) {
      // Network-level failure reaching api.resend.com.
      const e = err as Error;
      this.logger.error(
        `Failed to send "${msg.subject}" to ${to} after ${Date.now() - startedAt}ms ` +
          `[resend/network]: ${e.message}`,
      );
      return false;
    }
  }

  /**
   * `"Elevity" <noreply@…>` — the name is optional, the address is not.
   *
   * Resend will only accept a sender on a domain verified in the account, so
   * RESEND_FROM_EMAIL takes precedence whenever that transport is active.
   */
  private from(noReply?: boolean): string {
    const productAddress = 'noreply@elevityhub.com'; // also the default of RESEND_FROM_EMAIL
    const resendFrom = process.env.RESEND_FROM_EMAIL;
    const address =
      (this.resendClient && !(brandName() && resendFrom === productAddress) ? resendFrom : undefined) ||
      (noReply ? process.env.MAIL_NO_REPLY_ADDRESS : undefined) ||
      process.env.MAIL_FROM_ADDRESS ||
      process.env.MAIL_USERNAME ||
      // SW60: a client's mail falls back to its own site address, never the product's.
      (brandName() && URL.canParse(process.env.SINGLE_WORKSPACE_URL ?? '')
        ? `noreply@${new URL(process.env.SINGLE_WORKSPACE_URL!).hostname}`
        : undefined) ||
      productAddress;
    // SW60: a client's mail never shows the product's name; a sender name chosen for the client is kept.
    const chosen = process.env.MAIL_FROM_NAME;
    const name = !chosen || /elevity/i.test(chosen) ? (brandName() ?? chosen) : chosen;
    return name ? `"${name}" <${address}>` : address;
  }

  async onModuleDestroy(): Promise<void> {
    this.transporter?.close();
  }
}

/** RFC 2047 encode a header only when it carries non-ASCII (subjects usually do not). */
function encodeHeader(value: string): string {
  const isAscii = [...value].every((ch) => ch.charCodeAt(0) < 128);
  return isAscii
    ? value
    : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}
