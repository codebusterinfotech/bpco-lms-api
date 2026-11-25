// test/e2e/billing-link.e2e-spec.ts
//
// BP-3.7: the admin app's Billing buttons get a fresh one-time link to the
// portal, signed with the LMS → marketing key, valid 30 seconds. Learners can't.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor } from './helpers';
import { parseKeys, verifyJumpToken } from '../../src/common/internal-signing';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { TEST_TENANTS } from '../setup/test-env';

const KEYS = 'lm-test:test-lms-to-marketing-secret-0123456789';
const MAIN = TEST_TENANTS.main;
const LEARNER = { email: 'learner@billinglink.test', password: 'Learner@12345' };

describe('Billing link to the portal (BP-3.7)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;

  const http = () => request(app.getHttpServer());
  const login = async (email: string, password: string) =>
    cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(MAIN.subdomain)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  const billingLink = (cookie: string) =>
    http().post('/api/v1/workspace-status/billing-link').set('Host', hostFor(MAIN.subdomain)).set('Cookie', cookie);

  beforeAll(async () => {
    process.env.INTERNAL_KEYS_TO_MARKETING = KEYS;
    process.env.PORTAL_BASE_URL = 'https://account.example.test';
    app = await createTestApp();
    ds = app.get(DataSource);
    const { identity } = await app.get(IdentityService).findOrCreate(ds.manager, LEARNER.email, await bcrypt.hash(LEARNER.password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [MAIN.subdomain]);
    const [u] = await ds.query(
      `INSERT INTO "tenant_${MAIN.subdomain}".users (email_hash, email_enc, name, status, identity_id) VALUES ($1, $2, 'L', 'active', $3) RETURNING id`,
      [emailHash(LEARNER.email), encryptEmail(LEARNER.email), identity.id],
    );
    await ds.query(`INSERT INTO "tenant_${MAIN.subdomain}".user_roles (user_id, role) VALUES ($1, 'learner')`, [u.id]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id) VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(LEARNER.email), encryptEmail(LEARNER.email), t.id, u.id, identity.id],
    );
  });

  afterAll(async () => {
    delete process.env.INTERNAL_KEYS_TO_MARKETING;
    delete process.env.PORTAL_BASE_URL;
    await app.close();
  });

  it('an admin gets a portal link whose token is signed with the shared key, for this workspace and email, valid 30 s', async () => {
    const res = await billingLink(await login(MAIN.email, MAIN.password)).expect(200);
    expect(res.body.signedIn).toBe(true);
    const url = new URL(res.body.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://account.example.test/auth/lms');
    const check = verifyJumpToken(url.searchParams.get('t')!, parseKeys(KEYS));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [MAIN.subdomain]);
    expect(check.payload).toMatchObject({ w: t.id, e: MAIN.email });
    // SEC95: the clicking admin's login id too, which the portal matches to the stored owner.
    const [me] = await ds.query(`SELECT id FROM public.identities WHERE email_hash = $1`, [emailHash(MAIN.email)]);
    expect(check.payload.i).toBe(me.id);
    const left = check.payload.x - Math.floor(Date.now() / 1000);
    expect(left).toBeGreaterThan(25);
    expect(left).toBeLessThanOrEqual(30);
    // Wrong key or tampering is caught.
    expect(verifyJumpToken(url.searchParams.get('t')!, parseKeys('lm-test:another-secret-0123456789')).ok).toBe(false);
  });

  it('a learner is refused', async () => {
    await billingLink(await login(LEARNER.email, LEARNER.password)).expect(403);
  });

  // SEC83: an email set by a workspace admin is not proven, so the link must not vouch for it. Else a
  // co-admin moves the owner's email away, takes it on their own login, and opens the owner's portal.
  describe('SEC83 an unproven email is never vouched for', () => {
    const SUB = 'blswap';
    const OWNER = { email: 'owner@blswap.test', password: 'Owner@12345' };
    const CO = { email: 'co@blswap.test', password: 'CoAdmin@12345' };
    const on = (cookie: string) => ({
      post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
      patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    });
    const loginHere = async (email: string, password: string) =>
      cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]);
    const vouchedEmail = (url: string) => {
      const check = verifyJumpToken(new URL(url).searchParams.get('t')!, parseKeys(KEYS));
      if (!check.ok) throw new Error('bad token');
      return check.payload.e;
    };
    let ownerId = '';
    let coId = '';

    beforeAll(async () => {
      await app.get(TenantProvisioningService).provision({
        subdomain: SUB,
        name: 'BL Swap',
        kind: 'paid',
        authMode: 'both',
        firstAdminEmail: OWNER.email,
        firstAdminName: 'Owner',
        firstAdminPasswordHash: await bcrypt.hash(OWNER.password, 10),
      });
      const owner = on(await loginHere(OWNER.email, OWNER.password));
      const co = await owner
        .post('/api/v1/users', { email: CO.email, name: 'Co', roles: ['tenant_admin'], password: CO.password, mustChangePassword: false })
        .expect(201);
      coId = co.body.id;
      const [row] = await ds.query(`SELECT id FROM "tenant_${SUB}".users WHERE email_hash = $1`, [emailHash(OWNER.email)]);
      ownerId = row.id;
    });

    it('the owner (proven email) still gets a link for their email', async () => {
      const res = await on(await loginHere(OWNER.email, OWNER.password)).post('/api/v1/workspace-status/billing-link').expect(200);
      expect(vouchedEmail(res.body.url)).toBe(OWNER.email);
    });

    it('a co-admin added with an admin-set password gets a signed link with no email (the portal shows its owner message, as today)', async () => {
      const res = await on(await loginHere(CO.email, CO.password)).post('/api/v1/workspace-status/billing-link').expect(200);
      expect(res.body.signedIn).toBe(true);
      expect(vouchedEmail(res.body.url)).toBe('');
    });

    it("a co-admin who takes the owner's email gets no link for it", async () => {
      const co = on(await loginHere(CO.email, CO.password));
      await co.patch(`/api/v1/users/${ownerId}`, { email: 'moved@blswap.test' }).expect(200);
      await co.patch(`/api/v1/users/${coId}`, { email: OWNER.email }).expect(200);
      const swapped = on(await loginHere(OWNER.email, CO.password));
      const res = await swapped.post('/api/v1/workspace-status/billing-link').expect(200);
      expect(vouchedEmail(res.body.url)).not.toBe(OWNER.email);
    });
  });

  it('without a key the plain billing link comes back (not signed in)', async () => {
    const saved = process.env.INTERNAL_KEYS_TO_MARKETING;
    process.env.INTERNAL_KEYS_TO_MARKETING = '';
    try {
      const res = await billingLink(await login(MAIN.email, MAIN.password)).expect(200);
      expect(res.body).toMatchObject({ signedIn: false });
    } finally {
      process.env.INTERNAL_KEYS_TO_MARKETING = saved;
    }
  });
});
