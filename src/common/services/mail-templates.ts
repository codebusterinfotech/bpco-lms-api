// src/common/services/mail-templates.ts
//
// The four transactional mails. Each returns a { subject, text, html } body for
// MailService.send(). Kept as plain functions (no engine, no partials) — inline
// styles only, because most mail clients drop <style> blocks.
import { MailMessage } from './mail.service';

const BRAND = '#F97316'; // website orange for the one main button (elevity_marketing --el-orange)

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
    subject: 'Reset your ElevityHub password',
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
    subject: 'Your ElevityHub password-change code',
    text: `Your password-change code is ${otp}. It is valid for ${expiresInMin} minutes.\n`,
    html: layout(
      'Your password-change code',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         Enter this code to set a new password. It is valid for
         <strong>${expiresInMin} minutes</strong>.
       </p>
       <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:6px;color:#111827;">${otp}</p>
       <p style="margin:0;font-size:13px;color:#6b7280;">
         Never share this code. ElevityHub will never ask you for it.
       </p>`,
    ),
    noReply: true,
  };
}

const p = (html: string) => `<p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.6;">${html}</p>`;

/** Code that confirms a self-serve 2FA reset (DEC-24). */
export function twoFactorResetCodeMail(code: string, expiresInMin: number): Omit<MailMessage, 'to'> {
  return {
    subject: 'Your ElevityHub two-factor reset code',
    text: `Your code to reset two-factor authentication is ${code} (valid for ${expiresInMin} minutes).\n\nIf you did not ask for this, change your password.\n`,
    html: layout(
      'Two-factor reset code',
      p(`Your code is <strong style="font-size:20px;letter-spacing:2px;">${code}</strong>.`) +
        p(`It is valid for ${expiresInMin} minutes. If you did not ask for this, change your password.`),
    ),
  };
}

/** Sent to the person once a reset is scheduled, with the cancel link. */
export function twoFactorResetScheduledMail(cancelLink: string, resetAt: Date): Omit<MailMessage, 'to'> {
  const when = resetAt.toUTCString();
  return {
    subject: 'Two-factor authentication will be removed from your ElevityHub login',
    text: `Two-factor authentication will be removed from your login on ${when}.\n\nNot you? Cancel now:\n${cancelLink}\n`,
    html: layout(
      'Two-factor will be removed',
      p(`Two-factor authentication will be removed from your login on <strong>${when}</strong>.`) +
        p('Not you? Cancel it now and change your password:') +
        button(cancelLink, 'Cancel the reset'),
    ),
  };
}

/** Sent to workspace admins when one of their people schedules a 2FA reset. */
export function twoFactorResetAdminNoticeMail(person: string, workspace: string, resetAt: Date): Omit<MailMessage, 'to'> {
  const when = resetAt.toUTCString();
  return {
    subject: `Two-factor reset requested in ${workspace}`,
    text: `${person} asked to remove two-factor authentication from their login. It takes effect on ${when} unless they cancel.\n`,
    html: layout(
      'Two-factor reset requested',
      p(`<strong>${person}</strong> asked to remove two-factor authentication from their login (workspace <strong>${workspace}</strong>).`) +
        p(`It takes effect on ${when} unless they cancel. If this looks wrong, contact them.`),
    ),
  };
}

/** Sent to the person when 2FA was removed (reset completed, approved early, or turned off by an admin). */
export function twoFactorRemovedMail(how: string): Omit<MailMessage, 'to'> {
  return {
    subject: 'Two-factor authentication was removed from your ElevityHub login',
    text: `Two-factor authentication was removed from your login (${how}). Sign in and turn it on again from your security settings.\n`,
    html: layout(
      'Two-factor was removed',
      p(`Two-factor authentication was removed from your login (${how}).`) +
        p('Sign in and turn it on again from your security settings. If you did not expect this, change your password.'),
    ),
  };
}

export function inviteMail(link: string, expiresInDays: number): Omit<MailMessage, 'to'> {
  return {
    subject: "You've been invited to ElevityHub",
    text: `You've been invited to ElevityHub. Open this link to set your password and get started (valid for ${expiresInDays} days):\n\n${link}\n`,
    html: layout(
      "You've been invited to ElevityHub",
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

/** Admin created the account with a password (BP-1.3). Never contains the password. */
export function accountReadyMail(loginLink: string): Omit<MailMessage, 'to'> {
  return {
    subject: 'Your ElevityHub account is ready',
    text: `Your administrator has created an ElevityHub account for you. Sign in here:\n\n${loginLink}\n\nYour administrator will give you your password. You will be asked to choose your own the first time you sign in.\n`,
    html: layout(
      'Your ElevityHub account is ready',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         Your administrator has created an ElevityHub account for you.
         They will give you your password. You may be asked to choose your own
         the first time you sign in.
       </p>
       ${button(loginLink, 'Sign in')}`,
    ),
    noReply: true,
  };
}

/** Admin set a new password for an active member (BP-1.3). Never contains the password. */
export function passwordSetByAdminMail(loginLink: string): Omit<MailMessage, 'to'> {
  return {
    subject: 'Your ElevityHub password was changed by your administrator',
    text: `Your workspace administrator set a new password for your ElevityHub account, and you were signed out. Ask them for the new password, or use "Forgot password" on the sign-in page:\n\n${loginLink}\n`,
    html: layout(
      'Your password was changed by your administrator',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         Your workspace administrator set a new password for your ElevityHub
         account, and you were signed out. Ask them for the new password, or use
         <strong>Forgot password</strong> on the sign-in page.
       </p>
       ${button(loginLink, 'Go to sign in')}`,
    ),
    noReply: true,
  };
}

/** The 5th wrong password locked the account (BP-1.6, DEC-25). Sent once per lock. */
export function accountLockedMail(resetLink: string, minutes: number): Omit<MailMessage, 'to'> {
  return {
    subject: 'Someone tried to sign in to your ElevityHub account',
    text: `There were several wrong password attempts on your ElevityHub account, so it is locked for ${minutes} minutes. If this was you, wait and try again. Not you? Reset your password:\n\n${resetLink}\n`,
    html: layout(
      'Someone tried to sign in to your account',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         There were several wrong password attempts on your ElevityHub account,
         so it is locked for <strong>${minutes} minutes</strong>. If this was you,
         wait and try again. <strong>Not you?</strong> Reset your password.
       </p>
       ${button(resetLink, 'Reset my password')}`,
    ),
    noReply: true,
  };
}

/** Sign-in from a browser this person has not used before (BP-1.6, DEC-25). */
export function newDeviceMail(info: {
  workspace: string;
  device: string;
  when: string;
  ip: string;
  resetLink: string;
}): Omit<MailMessage, 'to'> {
  const details = `Workspace: ${info.workspace}\nDevice: ${info.device}\nTime: ${info.when}\nIP address: ${info.ip}`;
  return {
    subject: 'New sign-in to your ElevityHub account',
    text: `Your ElevityHub account was just used to sign in from a new device.\n\n${details}\n\nIf this was you, there is nothing to do. Not you? Reset your password now:\n\n${info.resetLink}\n`,
    html: layout(
      'New sign-in to your account',
      `<p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.6;">
         Your ElevityHub account was just used to sign in from a new device.
       </p>
       <p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.8;">
         Workspace: <strong>${info.workspace}</strong><br/>
         Device: <strong>${info.device}</strong><br/>
         Time: <strong>${info.when}</strong><br/>
         IP address: <strong>${info.ip}</strong>
       </p>
       <p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         If this was you, there is nothing to do. <strong>Not you?</strong> Reset your password now.
       </p>
       ${button(info.resetLink, 'Reset my password')}`,
    ),
    noReply: true,
  };
}

/** 90% of the user or storage limit reached (BP-1.8, DEC-16). Sent once per crossing. */
export function limitWarningMail(workspace: string, usage: string, upgradeLink: string): Omit<MailMessage, 'to'> {
  return {
    subject: `${workspace}: you are close to your plan limit`,
    text: `Your ElevityHub workspace ${workspace} is using ${usage}. At the limit, new people or uploads will be refused. Upgrade your plan:\n\n${upgradeLink}\n`,
    html: layout(
      'You are close to your plan limit',
      `<p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">
         Your workspace <strong>${workspace}</strong> is using <strong>${usage}</strong>.
         At the limit, new people or uploads will be refused.
       </p>
       ${button(upgradeLink, 'Upgrade plan')}`,
    ),
    noReply: true,
  };
}
