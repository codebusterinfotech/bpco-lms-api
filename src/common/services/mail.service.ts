// src/common/services/mail.service.ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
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
 * SMTP delivery for the handful of transactional mails the app sends:
 * password-reset links, password-change OTPs and user invites.
 *
 * Configuration is MAIL_* in .env. With no MAIL_USERNAME/MAIL_PASSWORD the
 * transport is never built and every send falls back to the original log stub —
 * so local dev keeps working without credentials, and the link/OTP stays
 * visible in the server log.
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

  /** True when credentials are configured — mail will actually leave the box. */
  get enabled(): boolean {
    return this.transport() !== null;
  }

  /**
   * Open a connection and authenticate without sending anything. Returns the
   * nodemailer error code (ETIMEDOUT, ECONNECTION, EAUTH, …) rather than
   * throwing, so callers can report which phase failed.
   */
  async verify(): Promise<{ ok: boolean; ms: number; code?: string; message?: string }> {
    const transport = this.transport();
    const startedAt = Date.now();
    if (!transport) return { ok: false, ms: 0, code: 'DISABLED', message: 'No MAIL_* credentials.' };
    try {
      await transport.verify();
      return { ok: true, ms: Date.now() - startedAt };
    } catch (err) {
      const e = err as Error & { code?: string };
      return { ok: false, ms: Date.now() - startedAt, code: e.code, message: e.message };
    }
  }

  /** @returns true when SMTP accepted the message; false when it was stubbed or failed. */
  async send(msg: MailMessage): Promise<boolean> {
    const to = maskEmail(msg.to);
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

  /** `"Elevity" <noreply@…>` — the name is optional, the address is not. */
  private from(noReply?: boolean): string {
    const address =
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
