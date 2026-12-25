// test/e2e/single-workspace.e2e-spec.ts
//
// SW1 Single-workspace mode (client copy): SINGLE_WORKSPACE pins every request to one
// workspace on one site address (SINGLE_WORKSPACE_URL). Central sign-in, the workspace
// picker, "Switch workspace", the internal API for the marketing system and the billing
// link are off. With the setting empty the product is unchanged: every other spec runs
// that way.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor, signedInternal, useInternalTestKey } from './helpers';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';
import { TEST_TENANTS } from '../setup/test-env';

const MAIN = TEST_TENANTS.main;
const OTHER = TEST_TENANTS.other;
const SITE = 'https://learn.single.test';
const SITE_HOST = 'learn.single.test';
const PERSON = { email: 'person@single-sw1.test', password: 'Person@12345' };

describe('SW1 single-workspace mode', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let google: jest.SpyInstance;
  const sentMail: MailMessage[] = [];
  let personCookie = '';
  let otherTenantId = '';

  const http = () => request(app.getHttpServer());
  const json = (path: string, host: string) => http().get(path).set('Host', host).set('Accept', 'application/json');
  const login = async (who: { email: string; password: string }, host = SITE_HOST) =>
    cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', host).send({ email: who.email, password: who.password }).expect(200)).headers[
        'set-cookie'
      ] as unknown as string[],
    );
  const turnOn = (name: string = MAIN.subdomain) => {
    process.env.SINGLE_WORKSPACE = name;
    process.env.SINGLE_WORKSPACE_URL = SITE;
  };
  const turnOff = () => {
    process.env.SINGLE_WORKSPACE = '';
    process.env.SINGLE_WORKSPACE_URL = '';
  };

  beforeAll(async () => {
    turnOn();
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    google = jest.spyOn(GoogleAuthService.prototype as any, 'exchangeCode');
    process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client';
    process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'test-secret';

    // A learner of the one workspace, used only by this spec.
    const { identity } = await app.get(IdentityService).findOrCreate(ds.manager, PERSON.email, await bcrypt.hash(PERSON.password, 10));
    const [main] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [MAIN.subdomain]);
    const [other] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [OTHER.subdomain]);
    otherTenantId = other.id;
    const [u] = await ds.query(
      `INSERT INTO "tenant_${MAIN.subdomain}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Single Person', 'active', $3) RETURNING id`,
      [emailHash(PERSON.email), encryptEmail(PERSON.email), identity.id],
    );
    await ds.query(`INSERT INTO "tenant_${MAIN.subdomain}".user_roles (user_id, role) VALUES ($1, 'learner')`, [u.id]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(PERSON.email), encryptEmail(PERSON.email), main.id, u.id, identity.id],
    );
  });

  afterAll(async () => {
    turnOff();
    jest.restoreAllMocks();
    await app.close();
  });

  it('SW-01 SW1: any host opens the one workspace (the site, localhost, an old workspace address, another domain)', async () => {
    for (const host of [SITE_HOST, 'localhost', hostFor(OTHER.subdomain), 'anything.example.org']) {
      const res = await json('/api/v1/health', host).expect(200);
      expect(res.body.workspace).toBe(true);
    }
  });

  it('SW-02 SW1: a person signs in on the site address and the session works there', async () => {
    personCookie = await login(PERSON);
    const me = await http().get('/api/v1/me').set('Host', SITE_HOST).set('Cookie', personCookie).expect(200);
    expect(me.body.user.email).toBe(PERSON.email);
    // One workspace everywhere: the same session is good on any host name that reaches this API.
    await http().get('/api/v1/me').set('Host', 'localhost').set('Cookie', personCookie).expect(200);
  });

  it('SW-03 SW1: people of another workspace in the database cannot sign in, even on its old address', async () => {
    await http()
      .post('/api/v1/auth/login')
      .set('Host', hostFor(OTHER.subdomain))
      .send({ email: OTHER.email, password: OTHER.password })
      .expect(401);
  });

  it('SW-04 SW1: central sign-in and the workspace picker are not found', async () => {
    await http().post('/api/v1/auth/central-login').set('Host', SITE_HOST).send({ email: PERSON.email, password: PERSON.password }).expect(404);
    await http().post('/api/v1/auth/workspace-picker').set('Host', SITE_HOST).send({ pickerToken: 'x'.repeat(32), tenantId: otherTenantId }).expect(404);
    await http().post('/api/v1/auth/picker-options').set('Host', SITE_HOST).send({ pickerToken: 'x'.repeat(32) }).expect(404);
  });

  it('SW-05 SW1: "Switch workspace" is not found; the list of workspaces has only this one', async () => {
    const list = await http().get('/api/v1/auth/my-workspaces').set('Host', SITE_HOST).set('Cookie', personCookie).expect(200);
    expect(list.body.workspaces).toHaveLength(1);
    expect(list.body.workspaces[0].current).toBe(true);
    await http()
      .post('/api/v1/auth/switch-workspace')
      .set('Host', SITE_HOST)
      .set('Cookie', personCookie)
      .send({ tenantId: otherTenantId })
      .expect(404);
  });

  it('SW-06 SW1: the internal API for the marketing system is not found, even with a good signature', async () => {
    useInternalTestKey();
    try {
      await signedInternal(app, 'GET', '/api/v1/internal/ping').expect(404);
      await signedInternal(app, 'POST', '/api/v1/internal/workspaces', { orderId: 'sw1-order', name: 'swnew' }).expect(404);
      const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM public.tenants WHERE subdomain = 'swnew'`);
      expect(n).toBe(0);
    } finally {
      delete process.env.INTERNAL_KEYS_FROM_MARKETING;
    }
  });

  it('SW-07 SW1: Google sign-in starts and returns on the site address, with no jump to app.', async () => {
    google.mockResolvedValue({ email: PERSON.email, sub: 'g-sw1-person' });
    const start = await http().get('/api/v1/auth/google/initiate').query({ keep: '1' }).set('Host', SITE_HOST).expect(302);
    const toGoogle = new URL(start.headers.location);
    expect(toGoogle.hostname).toBe('accounts.google.com');
    expect(toGoogle.searchParams.get('redirect_uri')).toBe(`${SITE}/api/v1/auth/google/callback`);

    const back = await http()
      .get('/api/v1/auth/google/callback')
      .query({ code: 'abc', state: toGoogle.searchParams.get('state') })
      .set('Host', SITE_HOST)
      .set('Cookie', cookiesFrom(start.headers['set-cookie'] as unknown as string[]))
      .expect(302);
    const landed = new URL(back.headers.location);
    expect(`${landed.origin}${landed.pathname}`).toBe(`${SITE}/auth/callback`);

    const session = await http()
      .post('/api/v1/auth/exchange')
      .set('Host', SITE_HOST)
      .set('X-Client-Platform', 'web')
      .send({ exchangeToken: landed.searchParams.get('exchange') })
      .expect(200);
    const cookie = cookiesFrom(session.headers['set-cookie'] as unknown as string[]);
    const me = await http().get('/api/v1/me').set('Host', SITE_HOST).set('Cookie', cookie).expect(200);
    expect(me.body.user.email).toBe(PERSON.email);
  });

  it('SW-08 SW1: a refused Google sign-in from the admin app goes back to the admin sign-in page on the site', async () => {
    google.mockResolvedValue({ email: 'nobody@single-sw1.test', sub: 'g-sw1-nobody' });
    const start = await http().get('/api/v1/auth/google/initiate').query({ to: 'admin' }).set('Host', SITE_HOST).expect(302);
    const back = await http()
      .get('/api/v1/auth/google/callback')
      .query({ code: 'abc', state: new URL(start.headers.location).searchParams.get('state') })
      .set('Host', SITE_HOST)
      .set('Cookie', cookiesFrom(start.headers['set-cookie'] as unknown as string[]))
      .expect(302);
    expect(back.headers.location).toBe(`${SITE}/admin/login?error=AUTH_GOOGLE_EMAIL_NOT_FOUND`);
  });

  it('SW-09 SW1: an emailed link is on the site address, with no workspace name in it', async () => {
    sentMail.length = 0;
    await http().post('/api/v1/auth/forgot-password').set('Host', SITE_HOST).send({ email: PERSON.email }).expect(200);
    const mail = sentMail.find((m) => m.to === PERSON.email);
    expect(mail).toBeDefined();
    const text = JSON.stringify(mail);
    expect(text).toContain(`${SITE}/admin/reset-password?token=`);
    expect(text).not.toContain(`${MAIN.subdomain}.`);
  });

  it('SW-10 SW1: workspace status has no billing link and the billing link route is not found', async () => {
    const admin = await login(MAIN);
    const status = await http().get('/api/v1/workspace-status').set('Host', SITE_HOST).set('Cookie', admin).expect(200);
    expect(status.body.status).toBe('active');
    expect(status.body.billingUrl).toBeNull();
    await http().post('/api/v1/workspace-status/billing-link').set('Host', SITE_HOST).set('Cookie', admin).expect(404);
  });

  it('SW-11 SW1: a workspace name that does not exist answers "not found"', async () => {
    turnOn('nosuchco');
    try {
      const res = await json('/api/v1/health', SITE_HOST).expect(404);
      expect(JSON.stringify(res.body)).toContain('TENANT_NOT_FOUND');
    } finally {
      turnOn();
    }
  });

  it('SW-12 SW1: with the setting empty the product is as before (workspace from the host, central sign-in there)', async () => {
    turnOff();
    try {
      await json('/api/v1/health', hostFor(MAIN.subdomain)).expect(200);
      const stranger = await json('/api/v1/health', 'anything.example.org').expect(404);
      expect(JSON.stringify(stranger.body)).toContain('TENANT_NOT_FOUND');
      // Reachable again: a wrong password is refused by the sign-in itself, not "not found".
      await http().post('/api/v1/auth/central-login').set('Host', 'localhost').send({ email: PERSON.email, password: 'Wrong@12345' }).expect(401);
    } finally {
      turnOn();
    }
  });
});
