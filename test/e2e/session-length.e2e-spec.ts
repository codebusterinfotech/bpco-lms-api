// test/e2e/session-length.e2e-spec.ts
//
// BP-1.4 / DEC-22: session length by role, "Keep me signed in", 1-hour access
// cookie, safe renewal (two tabs) + refresh reuse detection, device limit
// setting. Covers docs/design/BP-1.4-session-length.md §5.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { generate } from 'otplib';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';
import { createTestApp, hostFor, googleRoundTrip, exchangeFrom } from './helpers';

const DAY = 86_400_000;
const SUB = 'sesone';

describe('Session length by role (BP-1.4)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;

  const ADMIN = { email: 'admin@sesone.test', password: 'Admin@12345' };
  const LEARNER = { email: 'learner@sesone.test', password: 'Learner@12345' };
  const TEACHER = { email: 'teacher@sesone.test', password: 'Teacher@12345' };

  const http = () => request(app.getHttpServer());
  const login = (email: string, password: string, extra: object = {}) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password, ...extra });

  /** Set-Cookie line for one cookie name. */
  const setCookie = (res: request.Response, name: string): string | undefined =>
    ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith(`${name}=`));
  const maxAgeSec = (line: string | undefined): number | null => {
    const m = line?.match(/Max-Age=(\d+)/i);
    return m ? Number(m[1]) : null;
  };
  const valueOf = (line: string | undefined) => line!.split(';')[0];
  const refresh = (refreshCookie: string) =>
    http().post('/api/v1/auth/refresh').set('Host', hostFor(SUB)).set('Cookie', refreshCookie);

  /** The newest session row of a person. */
  const lastSession = async (email: string) =>
    (
      await ds.query(
        `SELECT s.* FROM "tenant_${SUB}".sessions s JOIN "tenant_${SUB}".users u ON u.id = s.user_id
          WHERE u.email_hash = $1 ORDER BY s.created_at DESC LIMIT 1`,
        [emailHash(email)],
      )
    )[0];
  const expectAbout = (date: Date | string, msFromNow: number) =>
    expect(Math.abs(new Date(date).getTime() - (Date.now() + msFromNow))).toBeLessThan(60_000);

  const addMember = async (email: string, password: string, roles: string[]) => {
    const { identity } = await identities.findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]);
    const [u] = await ds.query(
      `INSERT INTO "tenant_${SUB}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    for (const role of roles) {
      await ds.query(`INSERT INTO "tenant_${SUB}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    }
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), t.id, u.id, identity.id],
    );
    return u.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Session Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    await addMember(LEARNER.email, LEARNER.password, ['learner']);
    await addMember(TEACHER.email, TEACHER.password, ['learner', 'instructor']);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('length by role', () => {
    it('a learner gets 180 days; the access cookie lives 1 hour', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(200);
      expect(maxAgeSec(setCookie(res, 'elevity_auth'))).toBe(3600);
      expect(maxAgeSec(setCookie(res, 'elevity_refresh'))! / 86_400).toBeCloseTo(180, 1);
      const s = await lastSession(LEARNER.email);
      expect(s.persistent).toBe(true);
      expectAbout(s.expires_at, 180 * DAY);
    });

    it('an admin gets 30 days', async () => {
      const res = await login(ADMIN.email, ADMIN.password).expect(200);
      expect(maxAgeSec(setCookie(res, 'elevity_refresh'))! / 86_400).toBeCloseTo(30, 1);
      expectAbout((await lastSession(ADMIN.email)).expires_at, 30 * DAY);
    });

    it('an instructor who is also a learner gets 30 days', async () => {
      await login(TEACHER.email, TEACHER.password).expect(200);
      expectAbout((await lastSession(TEACHER.email)).expires_at, 30 * DAY);
    });

    it('the role is checked again at renewal (learner made instructor → 30 days)', async () => {
      const email = 'promoted@sesone.test';
      const id = await addMember(email, 'Promo@12345', ['learner']);
      const res = await login(email, 'Promo@12345').expect(200);
      expectAbout((await lastSession(email)).expires_at, 180 * DAY);
      await ds.query(`INSERT INTO "tenant_${SUB}".user_roles (user_id, role) VALUES ($1, 'instructor')`, [id]);
      const renewed = await refresh(valueOf(setCookie(res, 'elevity_refresh'))).expect(200);
      expect(maxAgeSec(setCookie(renewed, 'elevity_refresh'))! / 86_400).toBeCloseTo(30, 1);
      expectAbout((await lastSession(email)).expires_at, 30 * DAY);
    });
  });

  // ---------------------------------------------------------------------------
  describe('"Keep me signed in" unticked', () => {
    it('gives browser-session cookies and a 12-hour server limit, also after renewal', async () => {
      const res = await login(LEARNER.email, LEARNER.password, { keepSignedIn: false }).expect(200);
      for (const name of ['elevity_auth', 'elevity_refresh']) {
        const line = setCookie(res, name)!;
        expect(line).toBeDefined();
        expect(line).not.toMatch(/Max-Age|Expires/i);
      }
      const s = await lastSession(LEARNER.email);
      expect(s.persistent).toBe(false);
      expectAbout(s.expires_at, 12 * 3_600_000);

      const renewed = await refresh(valueOf(setCookie(res, 'elevity_refresh'))).expect(200);
      expect(setCookie(renewed, 'elevity_refresh')).not.toMatch(/Max-Age|Expires/i);
      expectAbout((await lastSession(LEARNER.email)).expires_at, 12 * 3_600_000);
    });

    it('carries through central sign-in to the workspace', async () => {
      const central = await http()
        .post('/api/v1/auth/central-login')
        .set('Host', 'localhost')
        .send({ email: LEARNER.email, password: LEARNER.password, keepSignedIn: false })
        .expect(200);
      const res = await http()
        .post('/api/v1/auth/exchange')
        .set('Host', hostFor(SUB))
        .send({ exchangeToken: central.body.exchangeToken })
        .expect(200);
      expect(setCookie(res, 'elevity_refresh')).not.toMatch(/Max-Age|Expires/i);
      expect((await lastSession(LEARNER.email)).persistent).toBe(false);
    });

    it('carries through Google sign-in (?keep=0)', async () => {
      jest.spyOn(GoogleAuthService.prototype as any, 'exchangeCode').mockResolvedValue({ email: LEARNER.email, sub: 'g-ses' });
      const back = await googleRoundTrip(app, { from: SUB, keep: '0' });
      const res = await exchangeFrom(app, back.headers.location).expect(200);
      expect(setCookie(res, 'elevity_refresh')).not.toMatch(/Max-Age|Expires/i);
      expect((await lastSession(LEARNER.email)).persistent).toBe(false);
    });

    it('carries through the 2FA code step', async () => {
      const email = 'tfa@sesone.test';
      await addMember(email, 'Tfa@12345', ['learner']);
      const first = await login(email, 'Tfa@12345').expect(200);
      const cookie = [valueOf(setCookie(first, 'elevity_auth')), valueOf(setCookie(first, 'elevity_refresh'))].join('; ');
      const setup = await http().post('/api/v1/auth/2fa/setup').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ password: 'Tfa@12345' }).expect(200);
      await http()
        .post('/api/v1/auth/2fa/enable')
        .set('Host', hostFor(SUB))
        .set('Cookie', cookie)
        .send({ code: await generate({ secret: setup.body.secret }) })
        .expect(200);
      await ds.query(`UPDATE public.identities SET totp_last_step = 0 WHERE email_hash = $1`, [emailHash(email)]);

      const challenge = await login(email, 'Tfa@12345', { keepSignedIn: false }).expect(200);
      expect(challenge.body.twoFactorRequired).toBe(true);
      const res = await http()
        .post('/api/v1/auth/2fa/verify')
        .set('Host', hostFor(SUB))
        .send({ challengeToken: challenge.body.challengeToken, code: await generate({ secret: setup.body.secret }) })
        .expect(200);
      expect(setCookie(res, 'elevity_refresh')).not.toMatch(/Max-Age|Expires/i);
      expect((await lastSession(email)).persistent).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  describe('safe renewal and reuse detection', () => {
    it('two renewals with the same token within 60 s both work (two tabs)', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(200);
      const r1 = valueOf(setCookie(res, 'elevity_refresh'));
      const first = await refresh(r1).expect(200);
      const r2 = valueOf(setCookie(first, 'elevity_refresh'));
      expect(r2).not.toBe(r1);

      const second = await refresh(r1).expect(200);
      expect(setCookie(second, 'elevity_auth')).toBeDefined();
      expect(setCookie(second, 'elevity_refresh')).toBeUndefined(); // keeps the new one from the other tab
      const me = await http()
        .get('/api/v1/me')
        .set('Host', hostFor(SUB))
        .set('Cookie', valueOf(setCookie(second, 'elevity_auth')))
        .expect(200);
      expect(me.body.email ?? me.body.user?.email).toBe(LEARNER.email);
      await refresh(r2).expect(200);
    });

    it('an old token used after 60 s ends the session', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(200);
      const r1 = valueOf(setCookie(res, 'elevity_refresh'));
      const first = await refresh(r1).expect(200);
      const r2 = valueOf(setCookie(first, 'elevity_refresh'));
      const s = await lastSession(LEARNER.email);
      await ds.query(`UPDATE "tenant_${SUB}".sessions SET rotated_at = now() - interval '2 minutes' WHERE id = $1`, [s.id]);

      const stolen = await refresh(r1).expect(401);
      expect(stolen.body.code ?? stolen.body.error?.code).toBe('AUTH_TOKEN_REVOKED');
      const [row] = await ds.query(`SELECT revoked_at, revoked_reason FROM "tenant_${SUB}".sessions WHERE id = $1`, [s.id]);
      expect(row.revoked_at).not.toBeNull();
      expect(row.revoked_reason).toBe('refresh_reuse');
      await refresh(r2).expect(401); // the real person signs in again
    });

    it('SEC53 a token replaced several renewals ago, used again, also ends the session', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(200);
      const r1 = valueOf(setCookie(res, 'elevity_refresh'));
      let current = r1;
      for (let i = 0; i < 3; i++) {
        const next = await refresh(current).expect(200); // the real person renews 3 times
        current = valueOf(setCookie(next, 'elevity_refresh'));
      }
      const s = await lastSession(LEARNER.email);
      const copied = await refresh(r1).expect(401); // the copy from 3 renewals ago
      expect(copied.body.code ?? copied.body.error?.code).toBe('AUTH_TOKEN_REVOKED');
      const [row] = await ds.query(`SELECT revoked_reason FROM "tenant_${SUB}".sessions WHERE id = $1`, [s.id]);
      expect(row.revoked_reason).toBe('refresh_reuse');
      await refresh(current).expect(401);
    });

    it('SEC53 a made-up token naming a session does nothing to sessions it does not belong to', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(200);
      const r1 = valueOf(setCookie(res, 'elevity_refresh'));
      await refresh('elevity_refresh=not-a-real-token').expect(401);
      await refresh(r1).expect(200); // nothing ended
    });

    it('SEC65 a forged token with a real session id but no valid signature does not end that session', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(200);
      const r1 = valueOf(setCookie(res, 'elevity_refresh'));
      const s = await lastSession(LEARNER.email);
      const forged = `elevity_refresh=${s.id}.${'ab'.repeat(48)}`; // right shape, made-up random and signature
      const out = await refresh(forged).expect(401);
      expect(out.body.code ?? out.body.error?.code).toBe('AUTH_TOKEN_REVOKED');
      const [row] = await ds.query(`SELECT revoked_at FROM "tenant_${SUB}".sessions WHERE id = $1`, [s.id]);
      expect(row.revoked_at).toBeNull();
      await refresh(r1).expect(200); // the real person keeps their session
    });
  });

  // ---------------------------------------------------------------------------
  it('the device limit comes from the setting', async () => {
    const email = 'devices@sesone.test';
    await addMember(email, 'Dev@12345', ['learner']);
    const before = process.env.SESSION_MAX_DEVICES;
    process.env.SESSION_MAX_DEVICES = '2';
    try {
      for (let i = 0; i < 3; i++) await login(email, 'Dev@12345').expect(200);
      const [{ n }] = await ds.query(
        `SELECT count(*)::int AS n FROM "tenant_${SUB}".sessions s JOIN "tenant_${SUB}".users u ON u.id = s.user_id
          WHERE u.email_hash = $1 AND s.revoked_at IS NULL`,
        [emailHash(email)],
      );
      expect(n).toBe(2);
    } finally {
      if (before === undefined) delete process.env.SESSION_MAX_DEVICES;
      else process.env.SESSION_MAX_DEVICES = before;
    }
  });
});
