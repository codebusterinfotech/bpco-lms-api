// src/common/services/mail.service.ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { maskEmail } from '../crypto/email-crypto';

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
 * Two transports, picked in this order:
 *
 *   1. Resend (RESEND_API_KEY) — an HTTPS API on :443. Preferred, because most
 *      cloud hosts (DigitalOcean, and AWS/Azure for :25) block outbound SMTP
 *      ports by default, which makes nodemailer time out on the TCP connect
 *      while the very same config works from a laptop.
 *   2. SMTP (MAIL_HOST/MAIL_USERNAME/MAIL_PASSWORD) — nodemailer.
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
@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private initialised = false;
  private resendClient: Resend | null = null;
  private resendInitialised = false;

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
    return this.resend() !== null || this.transport() !== null;
  }

  /** Which transport a send would use right now. */
  get provider(): 'resend' | 'smtp' | 'none' {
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
  async send(msg: MailMessage): Promise<boolean> {
    const to = maskEmail(msg.to);

    const resend = this.resend();
    if (resend) return this.sendViaResend(resend, msg, to);

    const transport = this.transport();
    if (!transport) {
      this.logger.log(`[email stub] ${to} — ${msg.subject}: ${msg.text}`);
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
    const address =
      (this.resendClient ? process.env.RESEND_FROM_EMAIL : undefined) ||
      (noReply ? process.env.MAIL_NO_REPLY_ADDRESS : undefined) ||
      process.env.MAIL_FROM_ADDRESS ||
      process.env.MAIL_USERNAME ||
      'noreply@elevityhub.com';
    const name = process.env.MAIL_FROM_NAME;
    return name ? `"${name}" <${address}>` : address;
  }

  async onModuleDestroy(): Promise<void> {
    this.transporter?.close();
  }
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}
