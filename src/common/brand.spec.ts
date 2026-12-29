// SW60: with BRAND_NAME set, no text that leaves the API says ElevityHub.
import { ArgumentsHost, ConflictException } from '@nestjs/common';
import { brandText, displayName } from './brand';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { MailMessage, MailService } from './services/mail.service';
import * as templates from './services/mail-templates';
import { workspaceBlock } from './workspace-status';

type Sent = { from: string; subject: string; text: string; html: string };

/** Sends through a fake transport and returns what would leave the server. */
async function sent(msg: MailMessage): Promise<Sent> {
  const service = new MailService();
  const out: Sent[] = [];
  Object.assign(service, {
    initialised: true,
    resendInitialised: true,
    transporter: { sendMail: async (m: Sent) => (out.push(m), { messageId: '1', response: 'ok' }), close: () => undefined },
  });
  await service.send(msg);
  return out[0];
}

/** What the browser gets for an error. */
function answer(error: unknown): { message: string } {
  let body = { message: '' };
  const response = { status: () => ({ json: (b: { message: string }) => (body = b) }) };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ headers: {}, method: 'GET', url: '/' }) }) };
  new GlobalExceptionFilter().catch(error, host as unknown as ArgumentsHost);
  return body;
}

describe('SW60 the client name in place of ElevityHub (API)', () => {
  const before = { ...process.env };
  beforeEach(() => {
    for (const k of ['GMAIL_REFRESH_TOKEN', 'RESEND_API_KEY', 'MAIL_FROM_ADDRESS', 'MAIL_USERNAME', 'MAIL_NO_REPLY_ADDRESS']) delete process.env[k];
    process.env.BRAND_NAME = 'BPCO';
    process.env.SINGLE_WORKSPACE_URL = 'https://learn.example.com';
    process.env.MAIL_FROM_NAME = 'Elevity';
  });
  afterEach(() => {
    process.env = { ...before };
  });

  it('BRN-01 SW60: without the setting every text stays as it is', async () => {
    process.env.BRAND_NAME = '';
    expect(displayName()).toBe('ElevityHub');
    expect(brandText('You already have an ElevityHub login.')).toBe('You already have an ElevityHub login.');
    const mail = await sent({ to: 'a@example.com', ...templates.passwordResetMail('https://x.test/r', 60) });
    expect(mail.subject).toBe('Reset your ElevityHub password');
    expect(mail.html).toContain('Elevity<span style="color:#2563EB;">Hub</span>');
    expect(mail.from).toBe('"Elevity" <noreply@elevityhub.com>');
  });

  it('BRN-02 SW60: with the setting the texts name the client, with the right "a" or "an"', () => {
    expect(brandText('You already have an ElevityHub login.')).toBe('You already have a BPCO login.');
    expect(brandText('An ElevityHub login')).toBe('A BPCO login');
    process.env.BRAND_NAME = 'Acme';
    expect(brandText('an ElevityHub login')).toBe('an Acme login');
  });

  it('BRN-03 SW60: no email says Elevity, in the sender, subject, text or picture of the mail', async () => {
    const at = new Date('2026-12-29T10:00:00Z');
    const all: Record<string, Omit<MailMessage, 'to'>> = {
      passwordResetMail: templates.passwordResetMail('https://x.test/r', 60),
      passwordOtpMail: templates.passwordOtpMail('123456', 10),
      twoFactorResetCodeMail: templates.twoFactorResetCodeMail('123456', 10),
      twoFactorResetScheduledMail: templates.twoFactorResetScheduledMail('https://x.test/c', at),
      twoFactorResetAdminNoticeMail: templates.twoFactorResetAdminNoticeMail('Person', 'Workspace', at),
      twoFactorRemovedMail: templates.twoFactorRemovedMail('approved early by ElevityHub support'),
      inviteMail: templates.inviteMail('https://x.test/i', 7),
      accountReadyMail: templates.accountReadyMail('https://x.test/l'),
      passwordSetByAdminMail: templates.passwordSetByAdminMail('https://x.test/l'),
      accountLockedMail: templates.accountLockedMail('https://x.test/r', 15),
      newDeviceMail: templates.newDeviceMail({ workspace: 'Workspace', device: 'Edge', when: 'today', ip: '1.2.3.4', resetLink: 'https://x.test/r' }),
      certificatesWaitingMail: templates.certificatesWaitingMail('Workspace', 'https://x.test/s'),
      limitWarningMail: templates.limitWarningMail('Workspace', '9 of 10 users', 'https://x.test/u'),
    };
    // A new template must be added above.
    expect(Object.keys(all).sort()).toEqual(Object.keys(templates).filter((k) => k.endsWith('Mail')).sort());
    for (const [name, msg] of Object.entries(all)) {
      const mail = await sent({ to: 'a@example.com', ...msg });
      expect({ name, found: /elevity/i.test(`${mail.from} ${mail.subject} ${mail.text} ${mail.html}`) }).toEqual({ name, found: false });
      expect(mail.html).toContain('The BPCO team');
    }
  });

  it('BRN-04 SW60: an error message names the client', () => {
    expect(answer(new ConflictException({ code: 'X', message: 'Another ElevityHub login already uses this email.' })).message).toBe(
      'Another BPCO login already uses this email.',
    );
    expect(workspaceBlock('suspended', ['learner'])?.message).toBe('This workspace is suspended. Contact BPCO support.');
  });

  it('BRN-05 SW60: a chosen sender name is kept', async () => {
    process.env.MAIL_FROM_NAME = 'BPCO Learning';
    process.env.MAIL_FROM_ADDRESS = 'learn@example.com';
    const mail = await sent({ to: 'a@example.com', subject: 's', text: 't' });
    expect(mail.from).toBe('"BPCO Learning" <learn@example.com>');
  });
});
