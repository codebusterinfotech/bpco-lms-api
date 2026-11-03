// src/common/services/mail-templates.ts
//
// The transactional mails. Each returns a { subject, text, html } body for
// MailService.send(). Kept as plain functions (no engine, no partials) — inline
// styles and tables only, because most mail clients drop <style> blocks.
// The look is the same brand card as the marketing emails
// (elevity_marketing_api email-card.ts); the repos share no code, so keep both in step.
import { MailMessage } from './mail.service';

const BRAND = '#F97316'; // website orange for the one main button (elevity_marketing --el-orange)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const strong = (text: string) => `<b style="color:#0F172A;">${esc(text)}</b>`;

/** Shared shell: brand header, centred card, one call-to-action, small print, team footer. */
function layout(heading: string, bodyHtml: string): string {
  return `<div style="background:#F1F5F9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;border-collapse:separate;">
    <tr>
      <td style="padding:20px 28px;border-bottom:3px solid ${BRAND};font-size:22px;font-weight:bold;color:#0F172A;">Elevity<span style="color:#2563EB;">Hub</span></td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 10px;font-size:20px;font-weight:bold;color:#0F172A;">${esc(heading)}</p>
        ${bodyHtml}
        <p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#64748B;">If you weren't expecting this email you can safely ignore it.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background:#F8FAFC;border-top:1px solid #E2E8F0;border-radius:0 0 10px 10px;font-size:13px;color:#64748B;">The ElevityHub team</td>
    </tr>
  </table>
</div>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;">
          <tr>
            <td style="background:${BRAND};border-radius:8px;"><a href="${href}" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:bold;color:#FFFFFF;text-decoration:none;">${label}</a></td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#64748B;word-break:break-all;">Or paste this link into your browser:<br>${href}</p>`;
}

/** A one-time code, in the blue of the marketing amount box. */
function codeBox(code: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:6px 0 20px;background:#EFF6FF;border-radius:8px;">
          <tr>
            <td style="padding:16px;font-size:30px;font-weight:bold;letter-spacing:6px;color:#1E40AF;text-align:center;">${esc(code)}</td>
          </tr>
        </table>`;
}

function detailRow(label: string, value: string): string {
  return `<tr>
            <td style="padding:10px 0;border-bottom:1px solid #E2E8F0;color:#64748B;font-size:14px;width:110px;vertical-align:top;">${label}</td>
            <td style="padding:10px 0;border-bottom:1px solid #E2E8F0;color:#0F172A;font-size:14px;">${esc(value)}</td>
          </tr>`;
}

const p = (html: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#475569;">${html}</p>`;

export function passwordResetMail(link: string, expiresInMin: number): Omit<MailMessage, 'to'> {
  return {
    subject: 'Reset your ElevityHub password',
    text: `Open this link to choose a new password (valid for ${expiresInMin} minutes):\n\n${link}\n`,
    html: layout(
      'Reset your password',
      p(`Click the button below to choose a new password. This link is valid for ${strong(`${expiresInMin} minutes`)} and can be used once.`) +
        button(link, 'Choose a new password'),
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
      p(`Enter this code to set a new password. It is valid for ${strong(`${expiresInMin} minutes`)}.`) +
        codeBox(otp) +
        p('Never share this code. ElevityHub will never ask you for it.'),
    ),
    noReply: true,
  };
}

/** Code that confirms a self-serve 2FA reset (DEC-24). */
export function twoFactorResetCodeMail(code: string, expiresInMin: number): Omit<MailMessage, 'to'> {
  return {
    subject: 'Your ElevityHub two-factor reset code',
    text: `Your code to reset two-factor authentication is ${code} (valid for ${expiresInMin} minutes).\n\nIf you did not ask for this, change your password.\n`,
    html: layout(
      'Two-factor reset code',
      p('Enter this code to reset two-factor authentication:') +
        codeBox(code) +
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
      p(`Two-factor authentication will be removed from your login on ${strong(when)}.`) +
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
      p(`${strong(person)} asked to remove two-factor authentication from their login (workspace ${strong(workspace)}).`) +
        p(`It takes effect on ${esc(when)} unless they cancel. If this looks wrong, contact them.`),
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
      p(`Two-factor authentication was removed from your login (${esc(how)}).`) +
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
      p(`An administrator has created an account for you. Accept the invitation to set your password and start learning. This link is valid for ${strong(`${expiresInDays} days`)}.`) +
        button(link, 'Accept invitation'),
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
      p('Your administrator has created an ElevityHub account for you. They will give you your password. You may be asked to choose your own the first time you sign in.') +
        button(loginLink, 'Sign in'),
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
      p(`Your workspace administrator set a new password for your ElevityHub account, and you were signed out. Ask them for the new password, or use ${strong('Forgot password')} on the sign-in page.`) +
        button(loginLink, 'Go to sign in'),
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
      p(`There were several wrong password attempts on your ElevityHub account, so it is locked for ${strong(`${minutes} minutes`)}. If this was you, wait and try again. ${strong('Not you?')} Reset your password.`) +
        button(resetLink, 'Reset my password'),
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
      p('Your ElevityHub account was just used to sign in from a new device.') +
        `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;border-collapse:collapse;">
          ${detailRow('Workspace', info.workspace)}
          ${detailRow('Device', info.device)}
          ${detailRow('Time', info.when)}
          ${detailRow('IP address', info.ip)}
        </table>` +
        p(`If this was you, there is nothing to do. ${strong('Not you?')} Reset your password now.`) +
        button(info.resetLink, 'Reset my password'),
    ),
    noReply: true,
  };
}

/** 90% of the user or storage limit reached (BP-1.8, DEC-16). Sent once per crossing. */
/** LF6: sent once to the workspace admins when certificates start waiting for a signatory. */
export function certificatesWaitingMail(workspace: string, settingsLink: string): Omit<MailMessage, 'to'> {
  return {
    subject: `${workspace}: certificates are waiting for a signatory`,
    text:
      `A learner in ${workspace} has finished a course, but their certificate can't be issued because no signatory is set up.\n\n` +
      `Add a default signatory on the Certificates page. Every waiting certificate is then issued at once and the learners are notified.\n\n` +
      `Until then, learners see that their certificate is being prepared.\n\n${settingsLink}\n`,
    html: layout(
      'Certificates are waiting for a signatory',
      p(`A learner in ${strong(workspace)} has finished a course, but their certificate can't be issued because no signatory is set up.`) +
        p('Add a default signatory on the Certificates page. Every waiting certificate is then issued at once and the learners are notified.') +
        p('Until then, learners see that their certificate is being prepared.') +
        button(settingsLink, 'Set up a signatory'),
    ),
    noReply: true,
  };
}

export function limitWarningMail(workspace: string, usage: string, upgradeLink: string): Omit<MailMessage, 'to'> {
  return {
    subject: `${workspace}: you are close to your plan limit`,
    text: `Your ElevityHub workspace ${workspace} is using ${usage}. At the limit, new people or uploads will be refused. Upgrade your plan:\n\n${upgradeLink}\n`,
    html: layout(
      'You are close to your plan limit',
      p(`Your workspace ${strong(workspace)} is using ${strong(usage)}. At the limit, new people or uploads will be refused.`) +
        button(upgradeLink, 'Upgrade plan'),
    ),
    noReply: true,
  };
}
