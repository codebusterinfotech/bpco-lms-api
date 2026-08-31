// src/common/services/mail-templates.ts
//
// The four transactional mails. Each returns a { subject, text, html } body for
// MailService.send(). Kept as plain functions (no engine, no partials) — inline
// styles only, because most mail clients drop <style> blocks.
import { MailMessage } from './mail.service';

const BRAND = '#4f46e5';

/** Shared shell: centred card, one call-to-action, small print. */
function layout(heading: string, bodyHtml: string): string {
  return `<div style="margin:0;padding:24px;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px;">
    <h1 style="margin:0 0 16px;font-size:20px;color:#111827;">${heading}</h1>
    ${bodyHtml}
    <p style="margin:32px 0 0;font-size:12px;color:#6b7280;">
      If you weren't expecting this email you can safely ignore it.
    </p>
  </div>
</div>`;
}

function button(href: string, label: string): string {
  return `<p style="margin:24px 0;">
    <a href="${href}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:600;">${label}</a>
  </p>
  <p style="margin:0;font-size:12px;color:#6b7280;word-break:break-all;">
    Or paste this link into your browser:<br>${href}
  </p>`;
}

export function passwordResetMail(link: string, expiresInMin: number): Omit<MailMessage, 'to'> {
  return {
    subject: 'Reset your Elevity Hub password',
    text: `Open this link to choose a new password (valid for ${expiresInMin} minutes):\n\n${link}\n`,
    html: layout(
      'Reset your password',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         Click the button below to choose a new password. This link is valid for
         <strong>${expiresInMin} minutes</strong> and can be used once.
       </p>
       ${button(link, 'Choose a new password')}`,
    ),
    noReply: true,
  };
}

export function passwordOtpMail(otp: string, expiresInMin: number): Omit<MailMessage, 'to'> {
  return {
    subject: 'Your Elevity Hub password-change code',
    text: `Your password-change code is ${otp}. It is valid for ${expiresInMin} minutes.\n`,
    html: layout(
      'Your password-change code',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         Enter this code to set a new password. It is valid for
         <strong>${expiresInMin} minutes</strong>.
       </p>
       <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:6px;color:#111827;">${otp}</p>
       <p style="margin:0;font-size:13px;color:#6b7280;">
         Never share this code. Elevity Hub will never ask you for it.
       </p>`,
    ),
    noReply: true,
  };
}

export function inviteMail(link: string, expiresInDays: number): Omit<MailMessage, 'to'> {
  return {
    subject: "You've been invited to Elevity Hub",
    text: `You've been invited to Elevity Hub. Open this link to set your password and get started (valid for ${expiresInDays} days):\n\n${link}\n`,
    html: layout(
      "You've been invited to Elevity Hub",
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         An administrator has created an account for you. Accept the invitation to
         set your password and start learning. This link is valid for
         <strong>${expiresInDays} days</strong>.
       </p>
       ${button(link, 'Accept invitation')}`,
    ),
    noReply: true,
  };
}
