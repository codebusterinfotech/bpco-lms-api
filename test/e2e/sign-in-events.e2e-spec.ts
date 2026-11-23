// test/e2e/sign-in-events.e2e-spec.ts
//
// OP71 (DEC-186) part 2b: every sign-in and account security event is written to the
// "Sign-in activity" store (tenant sign_in_events) of the workspace it belongs to; a failed
// sign-in at app. for a known email goes to each of the person's workspaces, an unknown email
// to public.platform_sign_in_events only. Mail and Google are faked; nothing leaves the machine.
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
import { TwoFactorCleanupService } from '../../src/modules/auth/services/two-factor-cleanup.service';
import { cookiesFrom, createTestApp, googleRoundTrip, hostFor, signedInternal, useInternalTestKey } from './helpers';

const A = 'sieva';
const B = 'sievb';
const CENTRAL = 'localhost';
const ADMIN = { email: 'admin@sieva.test', password: 'Admin@12345' };

interface Row {
  user_id: string | null;
  email_masked: string | null;
  email_hash: string | null;
  event: string;
  result: string;
  reason: string | null;
  method: string | null;
  source: string | null;
  attempt_no: number | null;
  session_id: string | null;
  details: Record<string, unknown> | null;
}

describe('Sign-in events (OP71 part 2b)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  const tenantIds: Record<string, string> = {};
  const sentMail: MailMessage[] = [];
  let google: jest.SpyInstance;

  const http = () => request(app.getHttpServer());
  const login = (sub: string, email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password });
  const central = (email: string, password: string) =>
    http().post('/api/v1/auth/central-login').set('Host', CENTRAL).set('X-Forwarded-For', '203.0.113.50').set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0').send({ email, password });
  const exchange = (sub: string, token: string) =>
    http().post('/api/v1/auth/exchange').set('Host', hostFor(sub)).send({ exchangeToken: token });
  const cookieOf = (res: request.Response) => cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  const lastMail = (to: string, pattern: RegExp): string => {
    const msg = [...sentMail].reverse().find((m) => m.to === to && pattern.test(m.text));
    const match = msg?.text.match(pattern);
    if (!match) throw new Error(`No matching mail for ${to}`);
    return match[1];
  };

  /** Rows of one event for one email in a workspace, oldest first. */
  const rows = (sub: string, event: string, email: string): Promise<Row[]> =>
    ds.query(`SELECT * FROM "tenant_${sub}".sign_in_events WHERE event = $1 AND email_hash = $2 ORDER BY occurred_at`, [
      event,
      emailHash(email),
    ]);
  const rowsOfUser = (sub: string, event: string, userId: string): Promise<Row[]> =>
    ds.query(`SELECT * FROM "tenant_${sub}".sign_in_events WHERE event = $1 AND user_id = $2 ORDER BY occurred_at`, [event, userId]);
  const platformRows = (email: string) =>
    ds.query(`SELECT * FROM public.platform_sign_in_events WHERE email_hash = $1 ORDER BY occurred_at`, [emailHash(email)]);
  /** Some rows are written without waiting (the answer keeps its timing): poll briefly. */
  const eventually = async <T>(read: () => Promise<T[]>, n = 1): Promise<T[]> => {
    for (let i = 0; i < 40; i++) {
      const r = await read();
      if (r.length >= n) return r;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    return read();
  };
  const latestSession = async (sub: string, userId: string): Promise<string> =>
    (await ds.query(`SELECT id FROM "tenant_${sub}".sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [userId]))[0].id;

  const addMember = async (sub: string, email: string, password: string, roles = ['learner']): Promise<string> => {
    const { identity } = await identities.findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [u] = await ds.query(
      `INSERT INTO "tenant_${sub}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    for (const role of roles) await ds.query(`INSERT INTO "tenant_${sub}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), tenantIds[sub], u.id, identity.id],
    );
    return u.id as string;
  };

  beforeAll(async () => {
    useInternalTestKey();
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    google = jest.spyOn(GoogleAuthService.prototype as any, 'exchangeCode');
    for (const sub of [A, B]) {
      const t = await app.get(TenantProvisioningService).provision({
        subdomain: sub,
        name: `Sign-in ${sub}`,
        kind: 'paid',
        authMode: 'both',
        firstAdminEmail: `admin@${sub}.test`,
        firstAdminName: 'Admin',
        firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
      });
      tenantIds[sub] = t.id;
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  describe('workspace sign-in page', () => {
    const P = { email: 'pw@sievents.test', password: 'Person@12345' };
    let uid = '';
    beforeAll(async () => {
      uid = await addMember(A, P.email, P.password);
    });

    it('SI-01 a wrong password, then the right one: failed row with attempt 1, success row with the session id', async () => {
      await login(A, P.email, 'Wrong@12345').expect(401);
      const [failed] = await rows(A, 'sign_in', P.email);
      expect(failed).toMatchObject({ result: 'failed', reason: 'wrong_password', method: 'password', source: 'workspace', user_id: uid, attempt_no: 1 });
      expect(failed.email_masked).not.toContain(P.email);

      await login(A, P.email, P.password).expect(200);
      const ok = (await rows(A, 'sign_in', P.email)).filter((r) => r.result === 'success');
      expect(ok).toHaveLength(1);
      expect(ok[0]).toMatchObject({ method: 'password', source: 'workspace', user_id: uid });
      expect(ok[0].session_id).toBe(await latestSession(A, uid));
    });

    it('SI-02 the 5th wrong password locks the login: account_locked in each workspace of the person, the tries only here', async () => {
      const L = { email: 'lock@sievents.test', password: 'Lock@12345' };
      const lid = await addMember(A, L.email, L.password);
      const lidB = await addMember(B, L.email, L.password);
      for (let i = 0; i < 5; i++) await login(A, L.email, 'Wrong@12345').expect(401);
      const failed = await rows(A, 'sign_in', L.email);
      expect(failed.map((r) => r.attempt_no)).toEqual([1, 2, 3, 4, 5]);
      const locked = await rows(A, 'account_locked', L.email);
      expect(locked).toHaveLength(1);
      expect(locked[0]).toMatchObject({ result: 'success', user_id: lid, source: 'workspace' });
      // DEC-186 (user a): the lock is on the login, so beta gets it too; the typed tries stay in acme.
      expect(await rows(B, 'account_locked', L.email)).toEqual([expect.objectContaining({ user_id: lidB })]);
      expect(await rows(B, 'sign_in', L.email)).toHaveLength(0);
      await login(A, L.email, L.password).expect(403);
      expect((await rows(A, 'sign_in', L.email)).at(-1)).toMatchObject({ result: 'failed', reason: 'locked' });
    });

    it('SI-03 an unknown email at the workspace page: no_user row with no member', async () => {
      const email = 'nobody@sievents.test';
      await login(A, email, 'Wrong@12345').expect(401);
      const [r] = await rows(A, 'sign_in', email);
      expect(r).toMatchObject({ result: 'failed', reason: 'no_user', user_id: null });
      expect(r.email_masked).not.toContain('nobody@');
    });

    it('SI-04 sign out and sign out everywhere', async () => {
      const cookie = cookieOf(await login(A, P.email, P.password).expect(200));
      const sid = await latestSession(A, uid);
      await http().post('/api/v1/auth/logout').set('Host', hostFor(A)).set('Cookie', cookie).expect(204);
      const out = await rowsOfUser(A, 'sign_out', uid);
      expect(out.at(-1)).toMatchObject({ result: 'success', session_id: sid });

      const cookie2 = cookieOf(await login(A, P.email, P.password).expect(200));
      await http().post('/api/v1/auth/logout-all').set('Host', hostFor(A)).set('Cookie', cookie2).expect(204);
      expect(await rowsOfUser(A, 'sign_out_all', uid)).toHaveLength(1);
    });

    it('SI-05 an old refresh token coming back ends the session: session_ended token_reuse', async () => {
      const refreshOf = (res: request.Response) => cookieOf(res).split('; ').find((c) => c.startsWith('elevity_refresh='))!;
      const first = refreshOf(await login(A, P.email, P.password).expect(200));
      const sid = await latestSession(A, uid);
      const refresh = (c: string) => http().post('/api/v1/auth/refresh').set('Host', hostFor(A)).set('Cookie', c);
      const second = refreshOf(await refresh(first).expect(200));
      await refresh(second).expect(200);
      await refresh(first).expect(401);
      const ended = await rowsOfUser(A, 'session_ended', uid);
      expect(ended.at(-1)).toMatchObject({ result: 'success', reason: 'token_reuse', session_id: sid });
    });
  });

  describe('app.elevityhub.com (central sign-in)', () => {
    const P = { email: 'both@sievents.test', password: 'Both@12345' };
    const ids: Record<string, string> = {};
    beforeAll(async () => {
      ids[A] = await addMember(A, P.email, P.password);
      ids[B] = await addMember(B, P.email, P.password);
    });

    it('SI-06 a known email failing at app. gets a row in each of its workspaces, none on the platform log', async () => {
      await central(P.email, 'Wrong@12345').expect(401);
      for (const sub of [A, B]) {
        const r = await rows(sub, 'sign_in', P.email);
        expect(r).toHaveLength(1);
        expect(r[0]).toMatchObject({ result: 'failed', reason: 'wrong_password', source: 'central', method: 'password', user_id: ids[sub], attempt_no: 1 });
        // The IP and browser of a sign-in at app. are saved too (they were missing before).
        expect(r[0]).toMatchObject({ ip_address: '203.0.113.50', user_agent: expect.stringContaining('Chrome') });
      }
      expect(await platformRows(P.email)).toHaveLength(0);
    });

    it('SI-07 an unknown email at app. goes to the platform log only', async () => {
      const email = 'ghost@sievents.test';
      await central(email, 'Wrong@12345').expect(401);
      const p = await platformRows(email);
      expect(p).toHaveLength(1);
      expect(p[0]).toMatchObject({ event: 'sign_in', result: 'failed', reason: 'no_user', source: 'central' });
      for (const sub of [A, B]) expect(await rows(sub, 'sign_in', email)).toHaveLength(0);
    });

    it('SI-08 a right password at app. + the picker: the success row is in the workspace entered', async () => {
      await ds.query(`UPDATE public.identities SET last_tenant_id = NULL WHERE email_hash = $1`, [emailHash(P.email)]);
      const res = await central(P.email, P.password).expect(200);
      expect(res.body.multiTenant).toBe(true);
      const pick = await http().post('/api/v1/auth/workspace-picker').set('Host', CENTRAL).send({ pickerToken: res.body.pickerToken, tenantId: tenantIds[B] }).expect(200);
      await exchange(B, pick.body.exchangeToken).expect(200);
      const ok = (await rows(B, 'sign_in', P.email)).filter((r) => r.result === 'success');
      expect(ok).toHaveLength(1);
      expect(ok[0]).toMatchObject({ method: 'password', source: 'central', user_id: ids[B] });
      expect(ok[0].session_id).toBe(await latestSession(B, ids[B]));
      expect((await rows(A, 'sign_in', P.email)).filter((r) => r.result === 'success')).toHaveLength(0);
    });

    it('SI-09 "Switch workspace": method switch, in the workspace switched to', async () => {
      const cookie = cookieOf(await login(A, P.email, P.password).expect(200));
      const sw = await http().post('/api/v1/auth/switch-workspace').set('Host', hostFor(A)).set('Cookie', cookie).send({ tenantId: tenantIds[B] }).expect(200);
      await exchange(B, sw.body.exchangeToken).expect(200);
      const last = (await rows(B, 'sign_in', P.email)).at(-1)!;
      expect(last).toMatchObject({ result: 'success', method: 'switch', user_id: ids[B] });
      expect(last.session_id).toBe(await latestSession(B, ids[B]));
    });

    it('SI-10 "Open workspace" from the portal: method portal', async () => {
      const link = await signedInternal(app, 'POST', `/api/v1/internal/workspaces/${tenantIds[A]}/login-token`, {}).expect(200);
      const token = new URL(link.body.url).searchParams.get('exchange')!;
      await exchange(A, token).expect(200);
      const last = (await rows(A, 'sign_in', `admin@${A}.test`)).at(-1)!;
      expect(last).toMatchObject({ result: 'success', method: 'portal' });
      expect(last.session_id).not.toBeNull();
    });

    it('SI-11 Google: unknown email on app. = platform row; an email mismatch from a workspace page = that workspace', async () => {
      google.mockResolvedValue({ email: 'gnobody@sievents.test', sub: 'g-nobody' });
      await googleRoundTrip(app);
      expect((await platformRows('gnobody@sievents.test'))[0]).toMatchObject({ result: 'failed', reason: 'no_user', method: 'google', source: 'central' });

      const identity = await identities.findByEmail(P.email);
      await identities.linkLogin(identity!.id, 'google', 'g-linked-other');
      google.mockResolvedValue({ email: P.email, sub: 'g-new-account' });
      const res = await googleRoundTrip(app, { from: A });
      expect(res.headers.location).toContain('AUTH_GOOGLE_EMAIL_MISMATCH');
      const r = (await rows(A, 'sign_in', P.email)).filter((x) => x.method === 'google');
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ result: 'failed', reason: 'google_email_mismatch', source: 'workspace', user_id: ids[A] });
      expect((await rows(B, 'sign_in', P.email)).filter((x) => x.method === 'google')).toHaveLength(0);
    });
  });

  describe('forgot and reset password', () => {
    const P = { email: 'reset@sievents.test', password: 'Reset@12345' };
    let uid = '';
    let uidB = '';
    beforeAll(async () => {
      uid = await addMember(A, P.email, P.password);
      uidB = await addMember(B, P.email, P.password);
    });

    it('SI-12 forgot password: same answer for a member and an unknown email, a row for each', async () => {
      const known = await http().post('/api/v1/auth/forgot-password').set('Host', hostFor(A)).send({ email: P.email }).expect(200);
      const unknown = await http().post('/api/v1/auth/forgot-password').set('Host', hostFor(A)).send({ email: 'lost@sievents.test' }).expect(200);
      expect(unknown.body).toEqual(known.body);
      expect((await eventually(() => rows(A, 'password_reset_requested', P.email)))[0]).toMatchObject({ result: 'success', user_id: uid, source: 'workspace' });
      expect((await eventually(() => rows(A, 'password_reset_requested', 'lost@sievents.test')))[0]).toMatchObject({ result: 'success', user_id: null });
    });

    it('SI-13 reset password: success in each workspace of the person, failed expired_code for a bad link', async () => {
      const token = lastMail(P.email, /token=([A-Za-z0-9_-]+)/);
      await http().post('/api/v1/auth/reset-password').set('Host', hostFor(A)).send({ token, newPassword: 'Fresh@12345' }).expect(200);
      expect((await rowsOfUser(A, 'password_reset', uid))[0]).toMatchObject({ result: 'success', method: 'link' });
      expect((await rowsOfUser(B, 'password_reset', uidB))[0]).toMatchObject({ result: 'success', method: 'link', source: 'workspace' });
      await http().post('/api/v1/auth/reset-password').set('Host', hostFor(A)).send({ token, newPassword: 'Fresh@12345' }).expect(401);
      const bad = await ds.query(`SELECT * FROM "tenant_${A}".sign_in_events WHERE event = 'password_reset' AND result = 'failed'`);
      expect(bad.at(-1)).toMatchObject({ reason: 'expired_code', user_id: null });
    });
  });

  describe('own password change (admin/learner app)', () => {
    const P = { email: 'change@sievents.test', password: 'Change@12345' };
    let uid = '';
    let uidB = '';
    let cookie = '';
    beforeAll(async () => {
      uid = await addMember(A, P.email, P.password);
      uidB = await addMember(B, P.email, P.password);
      cookie = cookieOf(await login(A, P.email, P.password).expect(200));
    });

    it('SI-14 with the current password: password_changed row, and no Changes-tab audit row any more', async () => {
      await http().post('/api/v1/me/change-password').set('Host', hostFor(A)).set('Cookie', cookie)
        .send({ currentPassword: 'Wrong@12345', newPassword: 'Next@12345' }).expect(401);
      await http().post('/api/v1/me/change-password').set('Host', hostFor(A)).set('Cookie', cookie)
        .send({ currentPassword: P.password, newPassword: 'Next@12345' }).expect(204);
      const r = await rowsOfUser(A, 'password_changed', uid);
      expect(r.map((x) => [x.result, x.reason, x.method])).toEqual([
        ['failed', 'wrong_password', 'password'],
        ['success', null, 'password'],
      ]);
      // DEC-186 (user a): the new password is the person's, so beta gets the success; the wrong try stays in acme.
      expect((await rowsOfUser(B, 'password_changed', uidB)).map((x) => [x.result, x.method])).toEqual([['success', 'password']]);
      const audit = await ds.query(`SELECT 1 FROM "tenant_${A}".audit_logs WHERE action = 'user.password_changed_self'`);
      expect(audit).toHaveLength(0);
    });

    it('SI-15 with the emailed code: code sent, no code yet = expired_code, wrong code, then success', async () => {
      const confirm = (otp: string) =>
        http().post('/api/v1/me/password-change/confirm-otp').set('Host', hostFor(A)).set('Cookie', cookie).send({ otp, newPassword: 'Third@12345' });
      await confirm('123456').expect(400);
      await http().post('/api/v1/me/password-change/request').set('Host', hostFor(A)).set('Cookie', cookie).send({ method: 'otp' }).expect(200);
      expect((await rowsOfUser(A, 'password_change_code_sent', uid))[0]).toMatchObject({ result: 'success', method: 'code' });
      const otp = lastMail(P.email, /code is (\d{6})/);
      await confirm(otp === '000000' ? '111111' : '000000').expect(400);
      await confirm(otp).expect(204);
      const r = (await rowsOfUser(A, 'password_changed', uid)).filter((x) => x.method === 'code');
      expect(r.map((x) => [x.result, x.reason])).toEqual([
        ['failed', 'expired_code'],
        ['failed', 'wrong_code'],
        ['success', null],
      ]);
      expect((await rowsOfUser(B, 'password_changed', uidB)).filter((x) => x.method === 'code').map((x) => x.result)).toEqual(['success']);
    });
  });

  describe('two-factor', () => {
    const T = { email: 'tfa@sievents.test', password: 'Tfa@12345' };
    const ids: Record<string, string> = {};
    let secret = '';
    let cookie = '';
    const allowNextCode = () => ds.query(`UPDATE public.identities SET totp_last_step = 0 WHERE email_hash = $1`, [emailHash(T.email)]);
    const all = (sub: string, event: string) => rowsOfUser(sub, event, ids[sub]);

    beforeAll(async () => {
      ids[A] = await addMember(A, T.email, T.password);
      ids[B] = await addMember(B, T.email, T.password);
      cookie = cookieOf(await login(A, T.email, T.password).expect(200));
    });

    it('SI-16 setup is a row where it was done; turning 2FA on is a row in each workspace of the person', async () => {
      const setup = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor(A)).set('Cookie', cookie).send({ password: T.password }).expect(200);
      secret = setup.body.secret;
      await http().post('/api/v1/auth/2fa/enable').set('Host', hostFor(A)).set('Cookie', cookie).send({ code: await generate({ secret }) }).expect(200);
      expect(await all(A, 'two_factor_setup')).toHaveLength(1);
      expect(await all(A, 'two_factor_enabled')).toHaveLength(1);
      expect(await all(B, 'two_factor_setup')).toHaveLength(0);
      expect(await all(B, 'two_factor_enabled')).toHaveLength(1);
    });

    it('SI-17 a wrong code at sign-in, then the right one: verify failed + success, then the sign-in with its session', async () => {
      const challenge = await login(A, T.email, T.password).expect(200);
      expect(challenge.body.twoFactorRequired).toBe(true);
      const verify = (code: string) =>
        http().post('/api/v1/auth/2fa/verify').set('Host', hostFor(A)).send({ challengeToken: challenge.body.challengeToken, code });
      const right = await generate({ secret });
      await verify(right === '000000' ? '111111' : '000000').expect(400);
      await allowNextCode();
      await verify(await generate({ secret })).expect(200);
      const v = await all(A, 'two_factor_verify');
      expect(v.map((x) => [x.result, x.reason, x.method])).toEqual([
        ['failed', 'wrong_code', 'code'],
        ['success', null, 'code'],
      ]);
      const signIn = (await all(A, 'sign_in')).at(-1)!;
      expect(signIn).toMatchObject({ result: 'success', method: 'password', source: 'workspace' });
      expect(signIn.session_id).toBe(await latestSession(A, ids[A]));
    });

    it('SI-18 self-serve reset: requested, confirmed and cancelled in every workspace of the person', async () => {
      const ask = () => http().post('/api/v1/auth/2fa/reset/request').set('Host', hostFor(A)).send({ email: T.email, password: T.password }).expect(200);
      await ask();
      const code = lastMail(T.email, /authentication is (\d{6})/);
      await http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor(A)).send({ email: T.email, code }).expect(200);
      const cancel = lastMail(T.email, /token=([a-f0-9]+)/);
      await http().post('/api/v1/auth/2fa/reset/cancel').set('Host', hostFor(A)).send({ token: cancel }).expect(200);
      for (const sub of [A, B]) {
        expect(await eventually(() => all(sub, 'two_factor_reset_requested'))).toHaveLength(1);
        expect(await all(sub, 'two_factor_reset_confirmed')).toHaveLength(1);
        expect(await all(sub, 'two_factor_reset_cancelled')).toHaveLength(1);
      }
    });

    it('SI-19 the daily clean-up finishing a due reset: two_factor_reset_done in every workspace', async () => {
      await http().post('/api/v1/auth/2fa/reset/request').set('Host', hostFor(A)).send({ email: T.email, password: T.password }).expect(200);
      const code = lastMail(T.email, /authentication is (\d{6})/);
      await http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor(A)).send({ email: T.email, code }).expect(200);
      await ds.query(`UPDATE public.identities SET totp_reset_at = now() - interval '1 minute' WHERE email_hash = $1`, [emailHash(T.email)]);
      expect(await app.get(TwoFactorCleanupService).run()).toBeGreaterThanOrEqual(1);
      for (const sub of [A, B]) expect(await all(sub, 'two_factor_reset_done')).toHaveLength(1);
    });

    it('SI-20 disable, and support approving a pending reset (internal API) in every workspace', async () => {
      // On again, then off with the password.
      const c = cookieOf(await login(A, T.email, T.password).expect(200));
      const setup = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor(A)).set('Cookie', c).send({ password: T.password }).expect(200);
      await http().post('/api/v1/auth/2fa/enable').set('Host', hostFor(A)).set('Cookie', c).send({ code: await generate({ secret: setup.body.secret }) }).expect(200);
      await http().post('/api/v1/auth/2fa/disable').set('Host', hostFor(A)).set('Cookie', c).send({ password: T.password }).expect(204);
      for (const sub of [A, B]) expect(await all(sub, 'two_factor_disabled')).toHaveLength(1);

      // On again with a pending reset; support approves it early.
      const c2 = cookieOf(await login(A, T.email, T.password).expect(200));
      const s2 = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor(A)).set('Cookie', c2).send({ password: T.password }).expect(200);
      await http().post('/api/v1/auth/2fa/enable').set('Host', hostFor(A)).set('Cookie', c2).send({ code: await generate({ secret: s2.body.secret }) }).expect(200);
      await http().post('/api/v1/auth/2fa/reset/request').set('Host', hostFor(A)).send({ email: T.email, password: T.password }).expect(200);
      const code = lastMail(T.email, /authentication is (\d{6})/);
      await http().post('/api/v1/auth/2fa/reset/confirm').set('Host', hostFor(A)).send({ email: T.email, code }).expect(200);
      await signedInternal(app, 'POST', '/api/v1/internal/identities/2fa-reset/approve', { email: T.email, reason: 'Lost phone, checked by call' }).expect(200);
      for (const sub of [A, B]) expect(await all(sub, 'two_factor_reset_approved')).toHaveLength(1);
    });
  });

  it('SI-21 no row in either store holds a full email address (masked + hash only)', async () => {
    const saved: Array<{ text: string }> = await ds.query(
      `SELECT concat_ws(' ', email_masked, details::text, user_agent) AS text FROM "tenant_${A}".sign_in_events
       UNION ALL SELECT concat_ws(' ', email_masked, details::text, user_agent) FROM "tenant_${B}".sign_in_events
       UNION ALL SELECT concat_ws(' ', email_masked, details::text, user_agent) FROM public.platform_sign_in_events`,
    );
    expect(saved.length).toBeGreaterThan(20);
    // A full address has its whole local part before the @; a masked one keeps only 2 letters.
    const full = saved.filter((r) => /[A-Za-z0-9._%+-]{3,}@/.test(r.text ?? ''));
    expect(full).toEqual([]);
  });
});
