// test/e2e/sign-in-method.e2e-spec.ts
//
// SEC47: a workspace's sign-in setting (both / password_only / google_only) is checked
// where every session is made, so the move from another workspace cannot skip it. The
// one written exception: accepting an invite on a Google-only workspace.
// Written as the attack: signed in with a password elsewhere, then switching in.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { generate } from 'otplib';
import { emailHash } from '../../src/common/crypto/email-crypto';
import { TotpService } from '../../src/modules/auth/services/totp.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const PERSON = { email: 'person@signmethod.test', password: 'Person@12345' };
const WS = {
  both: { sub: 'smboth', mode: 'both' as const },
  google: { sub: 'smgoogle', mode: 'google_only' as const },
  password: { sub: 'smpass', mode: 'password_only' as const },
};

describe('Every way in follows the workspace sign-in setting (SEC47)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const ids: Record<string, string> = {};
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const cookieOf = (res: request.Response) => cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  const tokenIn = (url: string) => new URL(url).searchParams.get('exchange')!;
  const exchange = (sub: string, token: string) => http().post('/api/v1/auth/exchange').set('Host', hostFor(sub)).send({ exchangeToken: token });

  /** Signs in to the "both" workspace with the password; 'google' marks that session as a Google sign-in. */
  const signedInBoth = async (method: 'password' | 'google') => {
    const res = await http().post('/api/v1/auth/login').set('Host', hostFor(WS.both.sub)).send(PERSON).expect(200);
    if (method === 'google') {
      await ds.query(`UPDATE "tenant_${WS.both.sub}".sessions SET auth_method = 'google' WHERE revoked_at IS NULL`);
    }
    return cookieOf(res);
  };
  const switchTo = async (cookie: string, target: keyof typeof WS) => {
    const res = await http()
      .post('/api/v1/auth/switch-workspace')
      .set('Host', hostFor(WS.both.sub))
      .set('Cookie', cookie)
      .send({ tenantId: ids[target] })
      .expect(200);
    return exchange(WS[target].sub, tokenIn(res.body.url));
  };

  beforeAll(async () => {
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    app = await createTestApp();
    ds = app.get(DataSource);
    for (const [key, w] of Object.entries(WS)) {
      const t = await app.get(TenantProvisioningService).provision({
        subdomain: w.sub,
        name: `Sign ${key}`,
        kind: 'paid',
        authMode: w.mode,
        firstAdminEmail: PERSON.email,
        firstAdminName: 'Person',
        firstAdminPasswordHash: await bcrypt.hash(PERSON.password, 10),
      });
      ids[key] = t.id;
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('M-01 signed in with a password elsewhere, the move into a Google-only workspace is refused', async () => {
    const res = await switchTo(await signedInBoth('password'), 'google');
    expect(res.status).toBe(403);
    expect(code(res)).toBe('AUTH_GOOGLE_REQUIRED');
  });

  it('M-02 the same move into a password-only workspace works', async () => {
    await switchTo(await signedInBoth('password'), 'password').then((r) => expect(r.status).toBe(200));
  });

  it('M-03 signed in with Google, the move keeps that: Google-only works, password-only is refused', async () => {
    const cookie = await signedInBoth('google');
    await switchTo(cookie, 'google').then((r) => expect(r.status).toBe(200));
    const res = await switchTo(cookie, 'password');
    expect(res.status).toBe(403);
    expect(code(res)).toBe('AUTH_PASSWORD_REQUIRED');
  });

  it('M-04 the one exception: an invite on a Google-only workspace can be accepted; later password sign-in is refused', async () => {
    const admin = cookieOf(await switchTo(await signedInBoth('google'), 'google'));
    const email = 'newbie@signmethod.test';
    await http().post('/api/v1/users').set('Host', hostFor(WS.google.sub)).set('Cookie', admin).send({ email, name: 'Newbie', roles: ['learner'] }).expect(201);
    const token = [...sentMail].reverse().find((m) => m.to === email && /token=/.test(m.text))!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
    await http()
      .post(`/api/v1/invites/${token}/accept`)
      .set('Host', hostFor(WS.google.sub))
      .send({ password: 'Newbie@12345' })
      .expect((r) => expect([200, 201]).toContain(r.status));
    const later = await http().post('/api/v1/auth/login').set('Host', hostFor(WS.google.sub)).send({ email, password: 'Newbie@12345' });
    expect(code(later)).toBe('AUTH_GOOGLE_REQUIRED');
  });

  it('M-05 SEC56 a person who already has 2FA on, accepting an invite: the code step first, then in (Google-only exception kept)', async () => {
    const email = 'tfa-invitee@signmethod.test';
    const PW = 'Invitee@12345';
    const inviteTo = async (target: keyof typeof WS, cookie: string) => {
      await http().post('/api/v1/users').set('Host', hostFor(WS[target].sub)).set('Cookie', cookie).send({ email, name: 'Invitee', roles: ['learner'] }).expect(201);
      return [...sentMail].reverse().find((m) => m.to === email && /token=/.test(m.text))!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
    };
    const accept = (target: keyof typeof WS, token: string) =>
      http().post(`/api/v1/invites/${token}/accept`).set('Host', hostFor(WS[target].sub)).send({ password: PW });

    // First invite (no login yet): sets the password, signed in straight away as before.
    await accept('both', await inviteTo('both', await signedInBoth('password'))).expect((r) => expect([200, 201]).toContain(r.status));
    // 2FA on for this login.
    const totp = app.get(TotpService);
    const { secret } = await totp.createEnrolment(email, 'ElevityHub');
    await ds.query(`UPDATE public.identities SET totp_secret_enc = $2, totp_enabled_at = now() WHERE email_hash = $1`, [emailHash(email), totp.encryptSeed(secret)]);

    // Second invite, to the Google-only workspace: the existing password, then the code step.
    const googleAdmin = cookieOf(await switchTo(await signedInBoth('google'), 'google'));
    const res = await accept('google', await inviteTo('google', googleAdmin));
    expect([200, 201]).toContain(res.status);
    expect(res.body.twoFactorRequired).toBe(true);
    expect(cookieOf(res)).not.toContain('elevity_auth=');
    const done = await http()
      .post('/api/v1/auth/2fa/verify')
      .set('Host', hostFor(WS.google.sub))
      .send({ challengeToken: res.body.challengeToken, code: await generate({ secret }) })
      .expect(200);
    expect(cookieOf(done)).toContain('elevity_auth=');
  });
});
