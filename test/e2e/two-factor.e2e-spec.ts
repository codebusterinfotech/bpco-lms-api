// test/e2e/two-factor.e2e-spec.ts
//
// BP-1.5 / DEC-24: two-factor rules. Covers docs/design/BP-1.5-two-factor.md §4.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { generate } from 'otplib';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';
import { CaptchaService } from '../../src/modules/auth/services/captcha.service';
import { signInternalRequest } from '../../src/common/internal-signing';
import { cookiesFrom, createTestApp, hostFor, googleRoundTrip, exchangeFrom } from './helpers';

describe('Two-factor rules', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  let provisioning: TenantProvisioningService;
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  const login = (sub: string, email: string, password: string, cookie = '') => {
    const r = http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password });
    return cookie ? r.set('Cookie', cookie) : r;
  };
  const cookieOf = (res: request.Response) => cookiesFrom(res.headers['set-cookie'] as unknown as string[]);

  const provision = async (sub: string, email: string, password: string) =>
    provisioning.provision({
      subdomain: sub,
      name: `${sub} Corp`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(password, 10),
    });

  /** Adds a person (new or existing login) to a workspace with the given roles. */
  const addMember = async (sub: string, email: string, password: string, roles: string[]) => {
    const { identity } = await identities.findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [sub]);
    const [u] = await ds.query(
      `INSERT INTO "tenant_${sub}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    for (const role of roles) {
      await ds.query(`INSERT INTO "tenant_${sub}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    }
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), t.id, u.id, identity.id],
    );
    return u.id as string;
  };

  /** Logs in (no 2FA yet), enrols 2FA through the API, returns the seed. */
  const enrol = async (sub: string, email: string, password: string): Promise<string> => {
    const cookie = cookieOf(await login(sub, email, password).expect(200));
    const setup = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor(sub)).set('Cookie', cookie).send({ password }).expect(200);
    const code = await generate({ secret: setup.body.secret });
    await http().post('/api/v1/auth/2fa/enable').set('Host', hostFor(sub)).set('Cookie', cookie).send({ code }).expect(200);
    return setup.body.secret as string;
  };

  /** Allows the next code inside the same 30-second window (replay guard) for tests. */
  const allowNextCode = (email: string) =>
    ds.query(`UPDATE public.identities SET totp_last_step = 0 WHERE email_hash = $1`, [emailHash(email)]);

  const codeFromMail = (to: string, pattern: RegExp): string => {
    const msg = [...sentMail].reverse().find((m) => m.to === to && pattern.test(m.text));
    const match = msg?.text.match(pattern);
    if (!match) throw new Error(`No matching mail for ${to}`);
    return match[1];
  };

  const twoFactorOn = async (email: string) =>
    !!(await ds.query(`SELECT totp_enabled_at FROM public.identities WHERE email_hash = $1`, [emailHash(email)]))[0]
      .totp_enabled_at;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    provisioning = app.get(TenantProvisioningService);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  describe('code step and trusted devices', () => {
    const P = { email: 'tfa@person.test', password: 'Tfa@12345' };
    let secret = '';

    beforeAll(async () => {
      await provision('tfaone', P.email, P.password);
      await provision('tfatwo', P.email, 'Ignored@12345');
      secret = await enrol('tfaone', P.email, P.password);
    });

    it('a 2FA user gets a challenge instead of a session, in every workspace', async () => {
      for (const sub of ['tfaone', 'tfatwo']) {
        const res = await login(sub, P.email, P.password).expect(200);
        expect(res.body.twoFactorRequired).toBe(true);
        expect(res.headers['set-cookie']).toBeUndefined();
      }
    });

    let trustCookie = '';
    it('"trust this device" skips the code next time on that workspace only', async () => {
      await allowNextCode(P.email);
      const challenge = await login('tfaone', P.email, P.password).expect(200);
      const verified = await http()
        .post('/api/v1/auth/2fa/verify')
        .set('Host', hostFor('tfaone'))
        .send({ challengeToken: challenge.body.challengeToken, code: await generate({ secret }), trustDevice: true })
        .expect(200);
      const td = (verified.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('elevity_td='))!;
      expect(td).toBeDefined();
      trustCookie = td.split(';')[0];

      const again = await login('tfaone', P.email, P.password, trustCookie).expect(200);
      expect(again.body.twoFactorRequired).toBeUndefined();
      expect(again.body.user.email).toBe(P.email);

      // Same cookie presented to another workspace: still asks for the code.
      const other = await login('tfatwo', P.email, P.password, trustCookie).expect(200);
      expect(other.body.twoFactorRequired).toBe(true);
    });

    it('a password change ends device trust', async () => {
      const session = cookieOf(await login('tfaone', P.email, P.password, trustCookie).expect(200));
      await http()
        .post('/api/v1/me/change-password')
        .set('Host', hostFor('tfaone'))
        .set('Cookie', session)
        .send({ currentPassword: P.password, newPassword: 'Tfa@67890' })
        .expect((r) => expect([200, 204]).toContain(r.status));
      const res = await login('tfaone', P.email, 'Tfa@67890', trustCookie).expect(200);
      expect(res.body.twoFactorRequired).toBe(true);
    });
  });

  describe('Google sign-in', () => {
    const G = { email: 'google2fa@person.test', password: 'Goog@12345' };

    beforeAll(async () => {
      await provision('gtfa', G.email, G.password);
      await enrol('gtfa', G.email, G.password);
      process.env.GOOGLE_CLIENT_ID = 'test-client';
      process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
      jest
        .spyOn(GoogleAuthService.prototype as any, 'exchangeCode')
        .mockResolvedValue({ email: G.email, sub: 'google-sub-2fa' });
    });

    it('asks for the 2FA code after Google instead of signing in', async () => {
      // Google returns to app. (BP-2.4); the jump into the workspace asks the code.
      const back = await googleRoundTrip(app, { from: 'gtfa' });
      const res = await exchangeFrom(app, back.headers.location).expect(200);
      expect(res.body.twoFactorRequired).toBe(true);
      const cookies = ((res.headers['set-cookie'] as unknown as string[]) ?? []).join(';');
      expect(cookies).not.toContain('elevity_auth=');
    });
  });

  describe('require 2FA for admins', () => {
    const A = { email: 'reqadmin@person.test', password: 'Req@12345' };
    const L = { email: 'reqlearner@person.test', password: 'Learn@12345' };
    let adminCookie = '';

    beforeAll(async () => {
      await provision('tfareq', A.email, A.password);
      await addMember('tfareq', L.email, L.password, ['learner']);
      adminCookie = cookieOf(await login('tfareq', A.email, A.password).expect(200));
      await http()
        .patch('/api/v1/admin/tenant-settings')
        .set('Host', hostFor('tfareq'))
        .set('Cookie', adminCookie)
        .send({ require_admin_2fa: true })
        .expect(200);
    });

    it('blocks admin endpoints for an admin without 2FA', async () => {
      const res = await http().get('/api/v1/admin/dashboard/summary').set('Host', hostFor('tfareq')).set('Cookie', adminCookie).expect(403);
      expect(res.body.code).toBe('AUTH_2FA_SETUP_REQUIRED');
    });

    it('still allows /me (with the flag) and 2FA setup', async () => {
      const me = await http().get('/api/v1/me').set('Host', hostFor('tfareq')).set('Cookie', adminCookie).expect(200);
      expect(me.body.twoFactorSetupRequired).toBe(true);
      await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor('tfareq')).set('Cookie', adminCookie).send({ password: A.password }).expect(200);
    });

    it('login tells the frontend that setup is required', async () => {
      const res = await login('tfareq', A.email, A.password).expect(200);
      expect(res.body.twoFactorSetupRequired).toBe(true);
    });

    it('learners are never forced', async () => {
      const cookie = cookieOf(await login('tfareq', L.email, L.password).expect(200));
      await http().get('/api/v1/learner/home').set('Host', hostFor('tfareq')).set('Cookie', cookie).expect(200);
    });

    it('after enrolling, the admin can use admin endpoints again', async () => {
      await ds.query(`UPDATE public.identities SET totp_secret_enc = NULL WHERE email_hash = $1`, [emailHash(A.email)]);
      const setup = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor('tfareq')).set('Cookie', adminCookie).send({ password: A.password }).expect(200);
      await http()
        .post('/api/v1/auth/2fa/enable')
        .set('Host', hostFor('tfareq'))
        .set('Cookie', adminCookie)
        .send({ code: await generate({ secret: setup.body.secret }) })
        .expect(200);
      await http().get('/api/v1/admin/dashboard/summary').set('Host', hostFor('tfareq')).set('Cookie', adminCookie).expect(200);
    });
  });

  describe('self-serve reset (lost phone + lost codes)', () => {
    const ADMIN = { email: 'rsadmin@person.test', password: 'RsAdmin@12345' };
    const R = { email: 'rsuser@person.test', password: 'RsUser@12345' };

    beforeAll(async () => {
      await provision('tfarst', ADMIN.email, ADMIN.password);
      await addMember('tfarst', R.email, R.password, ['learner']);
      await enrol('tfarst', R.email, R.password);
    });

    const request2 = (password: string) =>
      http().post('/api/v1/auth/2fa/reset/request').set('Host', hostFor('tfarst')).send({ email: R.email, password });

    it('a wrong password sends nothing (same answer either way)', async () => {
      const before = sentMail.length;
      const res = await request2('Wrong@12345').expect(200);
      expect(res.body.message).toMatch(/If the details are correct/);
      expect(sentMail.length).toBe(before);
    });

    it('SEC50 repeated wrong passwords here put the same captcha in front as sign-in', async () => {
      const keys = { RECAPTCHA_SECRET_KEY: process.env.RECAPTCHA_SECRET_KEY, RECAPTCHA_SITE_KEY: process.env.RECAPTCHA_SITE_KEY };
      process.env.RECAPTCHA_SECRET_KEY = 'test-secret';
      process.env.RECAPTCHA_SITE_KEY = 'test-site-key';
      // OP91: the failure counters live in Redis for 15 minutes, so start from 0 and
      // leave nothing behind (a rerun within 15 minutes got the captcha one try early).
      const IP = '10.50.0.1';
      const captcha = app.get(CaptchaService);
      await captcha.clearFailures(ADMIN.email, IP);
      try {
        const ask = () =>
          http()
            .post('/api/v1/auth/2fa/reset/request')
            .set('Host', hostFor('tfarst'))
            .set('X-Forwarded-For', IP)
            .send({ email: ADMIN.email, password: 'Wrong@12345' });
        for (let i = 0; i < 3; i++) await ask().expect(200); // same answer either way
        const res = await ask().expect(400);
        expect(res.body.code ?? res.body.error?.code).toBe('AUTH_CAPTCHA_REQUIRED');
      } finally {
        await captcha.clearFailures(ADMIN.email, IP);
        for (const [k, v] of Object.entries(keys)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    });

    it('a wrong emailed code is refused', async () => {
      await request2(R.password).expect(200);
      await http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor('tfarst')).send({ email: R.email, code: '000000' }).expect(400);
    });

    let cancelToken = '';
    it('the right code schedules the reset, emails a cancel link and tells the workspace admins', async () => {
      await request2(R.password).expect(200);
      const code = codeFromMail(R.email, /authentication is (\d{6})/);
      const res = await http()
        .post('/api/v1/auth/2fa/reset/confirm')
        .set('Host', hostFor('tfarst'))
        .send({ email: R.email, code })
        .expect(200);
      expect(new Date(res.body.resetAt).getTime()).toBeGreaterThan(Date.now() + 23 * 3600 * 1000);
      cancelToken = codeFromMail(R.email, /token=([a-f0-9]+)/);
      expect(sentMail.some((m) => m.to === ADMIN.email && /Two-factor reset requested/.test(m.subject))).toBe(true);
      // Still protected during the wait.
      expect((await login('tfarst', R.email, R.password).expect(200)).body.twoFactorRequired).toBe(true);
    });

    it('the cancel link stops it', async () => {
      await http().post('/api/v1/auth/2fa/reset/cancel').set('Host', hostFor('tfarst')).send({ token: cancelToken }).expect(200);
      const [row] = await ds.query(`SELECT totp_reset_at FROM public.identities WHERE email_hash = $1`, [emailHash(R.email)]);
      expect(row.totp_reset_at).toBeNull();
      await http().post('/api/v1/auth/2fa/reset/cancel').set('Host', hostFor('tfarst')).send({ token: cancelToken }).expect(400);
    });

    it('after the wait, the next login has no 2FA', async () => {
      await request2(R.password).expect(200);
      const code = codeFromMail(R.email, /authentication is (\d{6})/);
      await http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor('tfarst')).send({ email: R.email, code }).expect(200);
      await ds.query(`UPDATE public.identities SET totp_reset_at = now() - interval '1 minute' WHERE email_hash = $1`, [emailHash(R.email)]);
      const res = await login('tfarst', R.email, R.password).expect(200);
      expect(res.body.twoFactorRequired).toBeUndefined();
      expect(await twoFactorOn(R.email)).toBe(false);
    });
  });

  describe('early approval through the signed internal API (marketing super admin, BP-6.2)', () => {
    const S = { email: 'internal-early@person.test', password: 'Internal@12345' };
    const KEY = { keyId: 'mk-2fa-test', secret: 'test-2fa-secret-0123456789abcdef' };
    const PATH = '/api/v1/internal/identities/2fa-reset/approve';
    const signed = (body: object) => {
      const raw = JSON.stringify(body);
      const r = http().post(PATH).set('Host', 'api.localtest.me').set('Content-Type', 'application/json');
      for (const [k, v] of Object.entries(signInternalRequest({ method: 'POST', path: PATH, body: raw, ...KEY }))) r.set(k, v);
      return r.send(raw);
    };

    beforeAll(async () => {
      process.env.INTERNAL_KEYS_FROM_MARKETING = `${KEY.keyId}:${KEY.secret}`;
      process.env.INTERNAL_ALLOWED_IPS = '';
      await provision('tfaint', S.email, S.password);
      await enrol('tfaint', S.email, S.password);
    });

    afterAll(() => {
      delete process.env.INTERNAL_KEYS_FROM_MARKETING;
      delete process.env.INTERNAL_ALLOWED_IPS;
    });

    it('refuses when no reset is pending, then completes a pending one at once', async () => {
      expect((await signed({ email: S.email, reason: 'Identity checked on a video call' }).expect(409)).body.code).toBe('NO_PENDING_RESET');
      const identity = await identities.findByEmail(S.email);
      await identities.scheduleTwoFactorReset(identity!.id, 24);
      expect((await signed({ email: S.email, reason: 'Identity checked on a video call' }).expect(200)).body).toEqual({ approved: true });
      expect(await twoFactorOn(S.email)).toBe(false);
    });

    it('unknown email: 404; an unsigned call: refused', async () => {
      expect((await signed({ email: 'nobody@person.test', reason: 'Checked by phone' }).expect(404)).body.code).toBe('IDENTITY_NOT_FOUND');
      await http().post(PATH).set('Host', 'api.localtest.me').send({ email: S.email, reason: 'not signed' }).expect(401);
    });
  });

  describe('workspace admin turns off 2FA', () => {
    const ADMIN = { email: 'wsadmin@person.test', password: 'WsAdmin@12345' };
    const SOLO = { email: 'solo@person.test', password: 'Solo@12345' };
    const MULTI = { email: 'multi2fa@person.test', password: 'Multi@12345' };
    let adminCookie = '';
    let soloId = '';
    let multiId = '';

    beforeAll(async () => {
      await provision('tfaws', ADMIN.email, ADMIN.password);
      soloId = await addMember('tfaws', SOLO.email, SOLO.password, ['learner']);
      await provision('tfaelse', MULTI.email, MULTI.password);
      multiId = await addMember('tfaws', MULTI.email, MULTI.password, ['learner']);
      await enrol('tfaws', SOLO.email, SOLO.password);
      await enrol('tfaws', MULTI.email, MULTI.password);
      adminCookie = cookieOf(await login('tfaws', ADMIN.email, ADMIN.password).expect(200));
    });

    it('user detail shows when the admin may turn it off', async () => {
      const solo = await http().get(`/api/v1/users/${soloId}`).set('Host', hostFor('tfaws')).set('Cookie', adminCookie).expect(200);
      expect(solo.body.twoFactor).toEqual({ enabled: true, adminCanDisable: true });
      const multi = await http().get(`/api/v1/users/${multiId}`).set('Host', hostFor('tfaws')).set('Cookie', adminCookie).expect(200);
      expect(multi.body.twoFactor).toEqual({ enabled: true, adminCanDisable: false });
    });

    it('works for a person in this workspace only, and emails them', async () => {
      await http().post(`/api/v1/users/${soloId}/2fa/disable`).set('Host', hostFor('tfaws')).set('Cookie', adminCookie).expect(200);
      expect(await twoFactorOn(SOLO.email)).toBe(false);
      expect(sentMail.some((m) => m.to === SOLO.email && /removed/.test(m.subject))).toBe(true);
    });

    it('is refused for a person who uses the login in other workspaces', async () => {
      const res = await http().post(`/api/v1/users/${multiId}/2fa/disable`).set('Host', hostFor('tfaws')).set('Cookie', adminCookie).expect(409);
      expect(res.body.code).toBe('TWO_FACTOR_SHARED_LOGIN');
      expect(await twoFactorOn(MULTI.email)).toBe(true);
    });
  });

  describe('SEC54 setting 2FA up needs the password (or, with no password, a recent sign-in)', () => {
    const S = { email: 'setup54@person.test', password: 'Setup@12345' };
    const N = { email: 'nopass54@person.test', password: 'Nopass@12345' };
    const setup = (sub: string, cookie: string, body: object = {}) =>
      http().post('/api/v1/auth/2fa/setup').set('Host', hostFor(sub)).set('Cookie', cookie).send(body);

    beforeAll(async () => {
      await provision('tfasetup', S.email, S.password);
      await provision('tfanopw', N.email, N.password);
    });

    it('a password account: no or a wrong password is refused, the right one starts it', async () => {
      const cookie = cookieOf(await login('tfasetup', S.email, S.password).expect(200));
      const status = await http().get('/api/v1/auth/2fa/status').set('Host', hostFor('tfasetup')).set('Cookie', cookie).expect(200);
      expect(status.body.hasPassword).toBe(true);
      expect((await setup('tfasetup', cookie).expect(401)).body.code).toBe('PASSWORD_CURRENT_WRONG');
      expect((await setup('tfasetup', cookie, { password: 'Wrong@12345' }).expect(401)).body.code).toBe('PASSWORD_CURRENT_WRONG');
      expect((await setup('tfasetup', cookie, { password: S.password }).expect(200)).body.secret).toBeTruthy();
    });

    it('SEC66 wrong current passwords count toward the lockout; then even the right one is refused (2FA and change password)', async () => {
      const G = { email: 'guess66@person.test', password: 'Guess@12345' };
      await provision('tfapw66', G.email, G.password);
      const cookie = cookieOf(await login('tfapw66', G.email, G.password).expect(200));
      for (let i = 0; i < 5; i++) {
        expect((await setup('tfapw66', cookie, { password: `Wrong@1234${i}` }).expect(401)).body.code).toBe('PASSWORD_CURRENT_WRONG');
      }
      expect((await setup('tfapw66', cookie, { password: G.password }).expect(403)).body.code).toBe('AUTH_ACCOUNT_LOCKED');
      const change = await http().post('/api/v1/me/change-password').set('Host', hostFor('tfapw66')).set('Cookie', cookie)
        .send({ currentPassword: G.password, newPassword: 'Changed@12345' }).expect(403);
      expect(change.body.code).toBe('AUTH_ACCOUNT_LOCKED');
      const [row] = await ds.query(`SELECT locked_until FROM public.identities WHERE email_hash = $1`, [emailHash(G.email)]);
      expect(row.locked_until).not.toBeNull();
    });

    it('a Google-only account (no password): right after signing in it works; 20 minutes later it asks to sign in again', async () => {
      const cookie = cookieOf(await login('tfanopw', N.email, N.password).expect(200));
      await ds.query(`UPDATE public.identities SET password_hash = NULL WHERE email_hash = $1`, [emailHash(N.email)]); // now Google only
      const status = await http().get('/api/v1/auth/2fa/status').set('Host', hostFor('tfanopw')).set('Cookie', cookie).expect(200);
      expect(status.body.hasPassword).toBe(false);
      await setup('tfanopw', cookie).expect(200);
      await ds.query(`UPDATE "tenant_tfanopw".sessions SET created_at = now() - interval '20 minutes'`);
      expect((await setup('tfanopw', cookie).expect(401)).body.code).toBe('AUTH_RECENT_SIGN_IN_REQUIRED');
    });
  });

  describe('SEC57 wrong 2FA codes count on the person', () => {
    const P = { email: 'guess57@person.test', password: 'Guess@12345' };
    const Q = { email: 'parallel57@person.test', password: 'Paral@12345' };
    const challenge = async (sub: string, who: { email: string; password: string }) => {
      const res = await login(sub, who.email, who.password).expect(200);
      expect(res.body.twoFactorRequired).toBe(true);
      return res.body.challengeToken as string;
    };
    const wrong = (sub: string, token: string) =>
      http().post('/api/v1/auth/2fa/verify').set('Host', hostFor(sub)).send({ challengeToken: token, code: '000000' });
    const lockedUntil = async (email: string) =>
      (await ds.query(`SELECT locked_until FROM public.identities WHERE email_hash = $1`, [emailHash(email)]))[0].locked_until;
    const lockMails = (to: string) => sentMail.filter((m) => m.to === to && /Someone tried to sign in/.test(m.subject)).length;

    beforeAll(async () => {
      await provision('tfaguess', P.email, P.password);
      await enrol('tfaguess', P.email, P.password);
      await provision('tfapar', Q.email, Q.password);
      await enrol('tfapar', Q.email, Q.password);
    });

    it('signing in again does not bring new guesses: 4 wrong codes, a new sign-in, 1 more wrong code locks the person', async () => {
      const first = await challenge('tfaguess', P);
      for (let i = 0; i < 4; i++) await wrong('tfaguess', first).expect(400);
      expect(await lockedUntil(P.email)).toBeNull();
      const second = await challenge('tfaguess', P); // the right password again
      await wrong('tfaguess', second).expect(400);
      expect(new Date(await lockedUntil(P.email)).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
      expect(lockMails(P.email)).toBe(1);
    });

    it('10 wrong codes sent at the same moment each count: the person is locked, one email', async () => {
      const token = await challenge('tfapar', Q);
      await Promise.all(Array.from({ length: 10 }, () => wrong('tfapar', token)));
      expect(await lockedUntil(Q.email)).not.toBeNull();
      expect(lockMails(Q.email)).toBe(1);
    });
  });

  // SEC82: codes sent at the same moment must not get more than 5 comparisons. Each request used to
  // read the try count first and write it back after, so parallel requests all saw the same old count.
  describe('SEC82 parallel codes are compared at most 5 times', () => {
    const A = { email: 'burst82@person.test', password: 'Burst@12345' };
    const B = { email: 'many82@person.test', password: 'ManyCh@12345' };
    const R = { email: 'reset82@person.test', password: 'Reset@12345' };
    const W = { email: 'pwcode82@person.test', password: 'PwCode@12345' };
    const BURST = 30;
    let secretA = '';

    const challenge = async (sub: string, who: { email: string; password: string }) => {
      const res = await login(sub, who.email, who.password).expect(200);
      expect(res.body.twoFactorRequired).toBe(true);
      return res.body.challengeToken as string;
    };
    /** Distinct wrong codes: the current right code and its neighbours are never among them. */
    const wrongCodes = async (secret: string | null, n: number) => {
      const right = new Set<string>();
      if (secret) for (const d of [-30, 0, 30]) right.add(await generate({ secret, epoch: Math.floor(Date.now() / 1000) + d }));
      const out: string[] = [];
      for (let i = 1; out.length < n; i++) {
        const c = String(100000 + i * 7919).slice(-6);
        if (!right.has(c)) out.push(c);
      }
      return out;
    };
    const codeOf = (res: request.Response) => res.body.code ?? res.body.error?.code;
    const compared = (all: request.Response[], code: string) => all.filter((r) => codeOf(r) === code).length;

    beforeAll(async () => {
      await provision('tfa82a', A.email, A.password);
      secretA = await enrol('tfa82a', A.email, A.password);
      await provision('tfa82b', B.email, B.password);
      await enrol('tfa82b', B.email, B.password);
      await provision('tfa82r', R.email, R.password);
      await enrol('tfa82r', R.email, R.password);
      await provision('tfa82p', W.email, W.password);
    });

    it('one sign-in step: 30 wrong codes at once, at most 5 compared; the right code after them opens nothing', async () => {
      const token = await challenge('tfa82a', A);
      const all = await Promise.all(
        (await wrongCodes(secretA, BURST)).map((code) =>
          http().post('/api/v1/auth/2fa/verify').set('Host', hostFor('tfa82a')).send({ challengeToken: token, code }),
        ),
      );
      expect(all.every((r) => r.status !== 200)).toBe(true);
      expect(compared(all, 'AUTH_2FA_CODE_INVALID')).toBeLessThanOrEqual(5);
      await allowNextCode(A.email);
      const right = await http()
        .post('/api/v1/auth/2fa/verify')
        .set('Host', hostFor('tfa82a'))
        .send({ challengeToken: token, code: await generate({ secret: secretA }) });
      expect(right.status).not.toBe(200);
    });

    it('six sign-in steps of one person: 5 wrong codes on each at once, at most 5 compared in all', async () => {
      const tokens: string[] = [];
      for (let i = 0; i < 6; i++) tokens.push(await challenge('tfa82b', B));
      const codes = await wrongCodes(null, tokens.length * 5);
      const all = await Promise.all(
        codes.map((code, i) =>
          http().post('/api/v1/auth/2fa/verify').set('Host', hostFor('tfa82b')).send({ challengeToken: tokens[i % tokens.length], code }),
        ),
      );
      expect(compared(all, 'AUTH_2FA_CODE_INVALID')).toBeLessThanOrEqual(5);
    });

    it('2FA reset: 30 wrong emailed codes at once burn the code; the right one is then refused', async () => {
      await http().post('/api/v1/auth/2fa/reset/request').set('Host', hostFor('tfa82r')).send({ email: R.email, password: R.password }).expect(200);
      const code = codeFromMail(R.email, /authentication is (\d{6})/);
      const wrongs = (await wrongCodes(null, BURST)).filter((c) => c !== code);
      await Promise.all(
        wrongs.map((c) => http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor('tfa82r')).send({ email: R.email, code: c })),
      );
      await http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor('tfa82r')).send({ email: R.email, code }).expect(400);
      const [row] = await ds.query(`SELECT totp_reset_at FROM public.identities WHERE email_hash = $1`, [emailHash(R.email)]);
      expect(row.totp_reset_at).toBeNull();
    });

    it('password change code: 30 wrong codes at once burn the code; the right one is then refused', async () => {
      const cookie = cookieOf(await login('tfa82p', W.email, W.password).expect(200));
      const me = (url: string, body: object) => http().post(url).set('Host', hostFor('tfa82p')).set('Cookie', cookie).send(body);
      await me('/api/v1/me/password-change/request', { method: 'otp' }).expect(200);
      const otp = codeFromMail(W.email, /password-change code is (\d{6})/);
      const wrongs = (await wrongCodes(null, BURST)).filter((c) => c !== otp);
      await Promise.all(wrongs.map((c) => me('/api/v1/me/password-change/confirm-otp', { otp: c, newPassword: 'Burned@12345' })));
      await me('/api/v1/me/password-change/confirm-otp', { otp, newPassword: 'Burned@12345' }).expect(400);
      await login('tfa82p', W.email, W.password).expect(200);
    });

    it('password change code: the right code with a weak password keeps the code for the next try', async () => {
      const cookie = cookieOf(await login('tfa82p', W.email, W.password).expect(200));
      const me = (url: string, body: object) => http().post(url).set('Host', hostFor('tfa82p')).set('Cookie', cookie).send(body);
      await me('/api/v1/me/password-change/request', { method: 'otp' }).expect(200);
      const otp = codeFromMail(W.email, /password-change code is (\d{6})/);
      for (let i = 0; i < 5; i++) {
        const weak = await me('/api/v1/me/password-change/confirm-otp', { otp, newPassword: 'weak' }).expect(400);
        expect(codeOf(weak)).toBe('AUTH_PASSWORD_TOO_WEAK');
      }
      await me('/api/v1/me/password-change/confirm-otp', { otp, newPassword: 'Strong@12345' }).expect(204);
      await login('tfa82p', W.email, 'Strong@12345').expect(200);
    });
  });

  // SEC94: a right code is used once. The "already used" check was read at request start and saved
  // after, so the same code sent at the same moment opened more than one session.
  describe('SEC94 one right code opens one session, even sent many times at once', () => {
    const P = { email: 'once94@person.test', password: 'Once94@12345' };
    let secret = '';
    let backup: string[] = [];

    const challenge = async () => {
      const res = await login('tfa94', P.email, P.password).expect(200);
      expect(res.body.twoFactorRequired).toBe(true);
      return res.body.challengeToken as string;
    };
    const verify = (challengeToken: string, code: string) =>
      http().post('/api/v1/auth/2fa/verify').set('Host', hostFor('tfa94')).send({ challengeToken, code });

    beforeAll(async () => {
      await provision('tfa94', P.email, P.password);
      const cookie = cookieOf(await login('tfa94', P.email, P.password).expect(200));
      const setup = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor('tfa94')).set('Cookie', cookie).send({ password: P.password }).expect(200);
      secret = setup.body.secret;
      const enabled = await http()
        .post('/api/v1/auth/2fa/enable')
        .set('Host', hostFor('tfa94'))
        .set('Cookie', cookie)
        .send({ code: await generate({ secret }) })
        .expect(200);
      backup = enabled.body.recoveryCodes;
    });

    /**
     * A busy server: a pause after the person is read, so all requests read before any saves (on a
     * fast laptop the first save often lands before the others read, and the race stays hidden).
     */
    const withSlowReads = async <T>(run: () => Promise<T>): Promise<T> => {
      const original = identities.findById.bind(identities);
      const spy = jest.spyOn(identities, 'findById').mockImplementation(async (...args: Parameters<IdentityService['findById']>) => {
        const row = await original(...args);
        await new Promise((r) => setTimeout(r, 300));
        return row;
      });
      try {
        return await run();
      } finally {
        spy.mockRestore();
      }
    };

    it('the same app code on five sign-in steps at once: one session', async () => {
      await allowNextCode(P.email);
      const tokens: string[] = [];
      for (let i = 0; i < 5; i++) tokens.push(await challenge());
      const code = await generate({ secret });
      const all = await withSlowReads(() => Promise.all(tokens.map((t) => verify(t, code))));
      expect(all.filter((r) => r.status === 200)).toHaveLength(1);
    });

    it('the same backup code on five sign-in steps at once: one session, and the code is used up', async () => {
      const tokens: string[] = [];
      for (let i = 0; i < 5; i++) tokens.push(await challenge());
      const all = await withSlowReads(() => Promise.all(tokens.map((t) => verify(t, backup[0]))));
      expect(all.filter((r) => r.status === 200)).toHaveLength(1);
      // The right code goes first: the four refused ones can already count as wrong tries (when they come
      // after the winner), and one more wrong code would then lock the person, as it should (SEC57).
      await verify(await challenge(), backup[1]).expect(200); // the other backup codes still work
      await verify(await challenge(), backup[0]).expect(400);
    });
  });
});
