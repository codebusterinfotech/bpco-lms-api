// src/common/services/mail.service.ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { maskEmail } from '../crypto/email-crypto';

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
 * error level with the recipient masked.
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
    });
    this.logger.log(`SMTP ready: ${host}:${port} (${secure ? 'ssl' : 'starttls'})`);
    return this.transporter;
  }

  /** True when credentials are configured — mail will actually leave the box. */
  get enabled(): boolean {
    return this.transport() !== null;
  }

  async send(msg: MailMessage): Promise<void> {
    const transport = this.transport();
    if (!transport) {
      this.logger.log(`[email stub] ${maskEmail(msg.to)} — ${msg.subject}: ${msg.text}`);
      return;
    }

    try {
      const info = await transport.sendMail({
        from: this.from(msg.noReply),
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html ?? `<pre>${escapeHtml(msg.text)}</pre>`,
      });
      this.logger.log(`Sent "${msg.subject}" to ${maskEmail(msg.to)} (${info.messageId})`);
    } catch (err) {
      // Deliberately swallowed: the caller has already committed its side of the
      // work (token row, OTP in Redis) and must not 500 because SMTP is down.
      this.logger.error(
        `Failed to send "${msg.subject}" to ${maskEmail(msg.to)}: ${(err as Error).message}`,
      );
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
