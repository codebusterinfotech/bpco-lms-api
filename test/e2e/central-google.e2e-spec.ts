// test/e2e/central-google.e2e-spec.ts
//
// BP-2.4 / DEC-26, GL-20: Google sign-in through one return address on app.
// Google itself is faked at the code exchange. Covers
// docs/design/BP-2.4-central-google-sign-in.md §4 (API).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp, exchangeFrom, googleRoundTrip, hostFor } from './helpers';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';

const P = { email: 'person@gcentral.test', password: 'Person@12345' };
// gboth: both methods; gpw: password only; ggo: Google only; ganother: both.
const SUBS = { both: 'gboth', pw: 'gpw', go: 'ggo', another: 'ganother' } as const;
const APP = 'https://app.localtest.me';
const ws = (sub: string) => `https://${sub}.localtest.me`;

describe('Central Google sign-in (BP-2.4)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  const ids: Record<string, string> = {};
  let google: jest.SpyInstance;

  const http = () => request(app.getHttpServer());
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const asGoogle = (email: string, sub = `g-${email}`) => google.mockResolvedValue({ email, sub });
  const setLast = (tenantId: string | null) =>
    ds.query(`UPDATE public.identities SET last_tenant_id = $2 WHERE email_hash = $1`, [emailHash(P.email), tenantId]);

  const addMember = async (sub: string, email: string, password: string) => {
    const { identity } = await identities.findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [u] = await ds.query(
      `INSERT INTO "tenant_${sub}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    await ds.query(`INSERT INTO "tenant_${sub}".user_roles (user_id, role) VALUES ($1, 'learner')`, [u.id]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), ids[sub], u.id, identity.id],
    );
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    google = jest.spyOn(GoogleAuthService.prototype as any, 'exchangeCode');
    const provisioning = app.get(TenantProvisioningService);
    const modes = { both: 'both', pw: 'password_only', go: 'google_only', another: 'both' } as const;
    for (const [key, sub] of Object.entries(SUBS)) {
      const t = await provisioning.provision({
        subdomain: sub,
        name: `G ${sub}`,
        kind: 'paid',
        authMode: modes[key as keyof typeof modes],
        firstAdminEmail: `admin@${sub}.test`,
        firstAdminName: 'Admin',
        firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
      });
      ids[sub] = t.id;
    }
    for (const sub of Object.values(SUBS)) await addMember(sub, P.email, P.password);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('one return address on app.', () => {
    it('a start on a workspace address moves to app. first, keeping where it started', async () => {
      const res = await http().get('/api/v1/auth/google/initiate').query({ keep: '0' }).set('Host', hostFor(SUBS.both)).expect(302);
      expect(res.headers.location).toBe(`${APP}/api/v1/auth/google/initiate?from=${SUBS.both}&keep=0`);
    });

    it('Google is asked to return to app., never to the workspace', async () => {
      process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client';
      const res = await http().get('/api/v1/auth/google/initiate').query({ from: SUBS.both }).set('Host', 'localhost').expect(302);
      const url = new URL(res.headers.location);
      expect(url.host).toBe('accounts.google.com');
      expect(url.searchParams.get('redirect_uri')).toBe(`${APP}/api/v1/auth/google/callback`);
    });

    it('started on a workspace page: back into that workspace, signed in with Google', async () => {
      asGoogle(P.email);
      const back = await googleRoundTrip(app, { from: SUBS.both });
      expect(back.headers.location).toMatch(new RegExp(`^${ws(SUBS.both)}/auth/callback\\?exchange=`));
      const res = await exchangeFrom(app, back.headers.location).expect(200);
      expect(res.body.user).toBeDefined();
      const [s] = await ds.query(`SELECT auth_method FROM tenant_gboth.sessions ORDER BY created_at DESC LIMIT 1`);
      expect(s.auth_method).toBe('google');
    });

    it('a missing or reused check value is refused and goes back to the start page', async () => {
      const bad = await http().get('/api/v1/auth/google/callback').query({ code: 'abc', state: 'nope' }).set('Host', 'localhost').expect(302);
      expect(bad.headers.location).toBe(`${APP}/login?error=AUTH_GOOGLE_STATE_INVALID`);
    });

    it('an unknown workspace is never used as a return address', async () => {
      const res = await http().get('/api/v1/auth/google/initiate').query({ from: 'nosuchco' }).set('Host', 'localhost').expect(302);
      expect(res.headers.location).toBe(`${APP}/login?error=AUTH_GOOGLE_FAILED`);
    });

    it('from the admin app, errors go back to the admin sign-in page', async () => {
      const res = await http().get('/api/v1/auth/google/initiate').query({ from: SUBS.pw, to: 'admin' }).set('Host', 'localhost').expect(302);
      expect(res.headers.location).toBe(`${ws(SUBS.pw)}/admin/login?error=AUTH_PASSWORD_REQUIRED`);
    });
  });

  // ---------------------------------------------------------------------------
  describe('who may sign in (DEC-26 rules)', () => {
    it('Google never creates people: unknown email goes back with the message code', async () => {
      asGoogle('stranger@nowhere.test');
      const back = await googleRoundTrip(app, { from: SUBS.both });
      expect(back.headers.location).toBe(`${ws(SUBS.both)}/login?error=AUTH_GOOGLE_EMAIL_NOT_FOUND`);
      expect(await identities.findByEmail('stranger@nowhere.test')).toBeNull();
    });

    it('a member of another workspace only is not let into this one', async () => {
      await identities.findOrCreate(ds.manager, 'outsider@gcentral.test', null);
      asGoogle('outsider@gcentral.test');
      const back = await googleRoundTrip(app, { from: SUBS.both });
      expect(back.headers.location).toBe(`${ws(SUBS.both)}/login?error=AUTH_GOOGLE_EMAIL_NOT_FOUND`);
    });

    it('"password only" workspace refuses Google', async () => {
      const res = await http().get('/api/v1/auth/google/initiate').query({ from: SUBS.pw }).set('Host', 'localhost').expect(302);
      expect(res.headers.location).toBe(`${ws(SUBS.pw)}/login?error=AUTH_PASSWORD_REQUIRED`);
    });

    it('"Google only" workspace refuses a password, and Google works there', async () => {
      const pw = await http().post('/api/v1/auth/login').set('Host', hostFor(SUBS.go)).send({ email: P.email, password: P.password });
      expect(pw.status).toBe(403);
      expect(code(pw)).toBe('AUTH_GOOGLE_REQUIRED');
      asGoogle(P.email);
      const back = await googleRoundTrip(app, { from: SUBS.go });
      await exchangeFrom(app, back.headers.location).expect(200);
    });

    it('one Google account per person', async () => {
      await addMember(SUBS.both, 'second@gcentral.test', 'Second@12345');
      asGoogle('second@gcentral.test', `g-${P.email}`); // the Google account already linked to P
      const back = await googleRoundTrip(app, { from: SUBS.both });
      expect(back.headers.location).toBe(`${ws(SUBS.both)}/login?error=AUTH_GOOGLE_EMAIL_MISMATCH`);
    });
  });

  // ---------------------------------------------------------------------------
  describe('started on app.', () => {
    it('several workspaces that allow Google, none remembered: the picker (password-only one left out)', async () => {
      await setLast(null);
      asGoogle(P.email);
      const back = await googleRoundTrip(app);
      expect(back.headers.location).toMatch(new RegExp(`^${APP}/login\\?picker=`));
      const pickerToken = new URL(back.headers.location).searchParams.get('picker');
      const opts = await http().post('/api/v1/auth/picker-options').set('Host', 'localhost').send({ pickerToken }).expect(200);
      expect(opts.body.tenants.map((t: { subdomain: string }) => t.subdomain).sort()).toEqual([SUBS.another, SUBS.both, SUBS.go].sort());

      const picked = await http()
        .post('/api/v1/auth/workspace-picker')
        .set('Host', 'localhost')
        .send({ pickerToken, tenantId: ids[SUBS.another] })
        .expect(200);
      await exchangeFrom(app, `${ws(SUBS.another)}/auth/callback?exchange=${picked.body.exchangeToken}`).expect(200);
      const [s] = await ds.query(`SELECT auth_method FROM tenant_ganother.sessions ORDER BY created_at DESC LIMIT 1`);
      expect(s.auth_method).toBe('google');
    });

    it('the last workspace is remembered: straight in', async () => {
      asGoogle(P.email);
      const back = await googleRoundTrip(app);
      expect(back.headers.location).toMatch(new RegExp(`^${ws(SUBS.another)}/auth/callback\\?exchange=`));
    });

    it('only "password only" workspaces: says to use email and password', async () => {
      await addMember(SUBS.pw, 'pwonly@gcentral.test', 'PwOnly@12345');
      asGoogle('pwonly@gcentral.test');
      const back = await googleRoundTrip(app);
      expect(back.headers.location).toBe(`${APP}/login?error=AUTH_PASSWORD_REQUIRED`);
    });

    it('password sign-in on app. leaves "Google only" workspaces out', async () => {
      await setLast(null);
      const res = await http().post('/api/v1/auth/central-login').set('Host', 'localhost').send({ email: P.email, password: P.password }).expect(200);
      expect(res.body.tenants.map((t: { subdomain: string }) => t.subdomain).sort()).toEqual([SUBS.another, SUBS.both, SUBS.pw].sort());
    });

    it('password sign-in on app. with only "Google only" workspaces: says to use Google', async () => {
      await addMember(SUBS.go, 'goonly@gcentral.test', 'GoOnly@12345');
      const res = await http().post('/api/v1/auth/central-login').set('Host', 'localhost').send({ email: 'goonly@gcentral.test', password: 'GoOnly@12345' });
      expect(res.status).toBe(403);
      expect(code(res)).toBe('AUTH_GOOGLE_REQUIRED');
    });
  });
});
