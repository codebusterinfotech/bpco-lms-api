// src/common/services/mail-templates.spec.ts
import * as T from './mail-templates';

// Website look in every transactional mail (user 2026-10-29): product name "ElevityHub",
// main button in the website orange #F97316 (was purple #4f46e5).
const link = 'https://acme.elevityhub.com/x';
const when = new Date('2026-10-29T10:00:00Z');
const mails = {
  passwordReset: T.passwordResetMail(link, 30),
  passwordOtp: T.passwordOtpMail('123456', 10),
  twoFactorResetCode: T.twoFactorResetCodeMail('123456', 10),
  twoFactorResetScheduled: T.twoFactorResetScheduledMail(link, when),
  twoFactorResetAdminNotice: T.twoFactorResetAdminNoticeMail('Asha', 'Acme', when),
  twoFactorRemoved: T.twoFactorRemovedMail('by your admin'),
  invite: T.inviteMail(link, 7),
  accountReady: T.accountReadyMail(link),
  passwordSetByAdmin: T.passwordSetByAdminMail(link),
  accountLocked: T.accountLockedMail(link, 15),
  newDevice: T.newDeviceMail({ workspace: 'Acme', device: 'Chrome on Windows', when: 'now', ip: '1.2.3.4', resetLink: link }),
  limitWarning: T.limitWarningMail('Acme', '45 of 50 users', link),
};

describe('mail templates (brand)', () => {
  it.each(Object.entries(mails))('%s never says "Elevity Hub"', (_name, m) => {
    expect(`${m.subject}\n${m.text}\n${m.html}`).not.toContain('Elevity Hub');
  });

  it.each(Object.entries(mails))('%s is on the brand card', (_name, m) => {
    expect(m.html).toContain('border-bottom:3px solid #F97316');
    expect(m.html).toContain('Elevity<span style="color:#2563EB;">Hub</span>');
    expect(m.html).toContain('The ElevityHub team');
  });

  it('a workspace name cannot add HTML to a mail', () => {
    expect(T.limitWarningMail('<b>Acme</b>', '45 of 50 users', link).html).not.toContain('<b>Acme</b>');
  });

  it('the main button is the website orange, not the old purple', () => {
    const html = mails.passwordReset.html ?? '';
    expect(html).toContain('background:#F97316');
    expect(html.toLowerCase()).not.toContain('#4f46e5');
  });

  it('the reset mail subject uses the product name', () => {
    expect(mails.passwordReset.subject).toBe('Reset your ElevityHub password');
  });
});
