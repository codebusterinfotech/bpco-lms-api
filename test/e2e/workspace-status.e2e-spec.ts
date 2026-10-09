// test/e2e/workspace-status.e2e-spec.ts
//
// BP-1.7 / DEC-3, DEC-16, DEC-25 rule 4, GL-10: workspace status enforced on
// every sign-in path and every API call. Covers docs/design/BP-1.7-workspace-status.md §6.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor } from './helpers';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';

const SUB = 'wsone';
const DAY = 86_400_000;
const ADMIN = { email: 'admin@wsone.test', password: 'Admin@12345' };
const LEARNER = { email: 'learner@wsone.test', password: 'Learner@12345' };

describe('Workspace status (BP-1.7)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  let tenantId = '';
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const login = (email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password });
  const cookieOf = (res: request.Response) => cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  const get = (url: string, cookie: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
  const setStatus = (body: object) =>
    http()
      .post(`/api/v1/superadmin/tenants/${tenantId}/status`)
      .set('Host', 'localhost')
      .set('X-Superadmin-Token', 'test-superadmin-token')
      .send(body);
  const central = (email: string, password: string) =>
    http().post('/api/v1/auth/central-login').set('Host', 'localhost').send({ email, password });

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
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    const provisioning = app.get(TenantProvisioningService);
    await provisioning.provision({
      subdomain: SUB,
      name: 'WS One',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    [{ id: tenantId }] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]);
    await addMember(SUB, LEARNER.email, LEARNER.password, ['learner']);
    await addMember(SUB, 'teacher@wsone.test', 'Teacher@12345', ['learner', 'instructor']);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('paused', () => {
    let learnerCookie = '';
    let adminCookie = '';
    let inviteToken = '';

    beforeAll(async () => {
      learnerCookie = cookieOf(await login(LEARNER.email, LEARNER.password).expect(200));
      adminCookie = cookieOf(await login(ADMIN.email, ADMIN.password).expect(200));
      // An invite sent before the pause.
      const created = await http()
        .post('/api/v1/users')
        .set('Host', hostFor(SUB))
        .set('Cookie', adminCookie)
        .send({ email: 'invited@wsone.test', name: 'Invited', roles: ['learner'] })
        .expect(201);
      expect(created.body.id).toBeDefined();
      inviteToken = sentMail.filter((m) => m.to === 'invited@wsone.test').at(-1)!.text.match(/token=([A-Za-z0-9_-]+)/)![1];

      await setStatus({ status: 'paused', reason: 'trial_ended' }).expect(200);
    });

    it('the change is audited', async () => {
      const [row] = await ds.query(
        `SELECT details FROM public.platform_audit_logs WHERE action = 'tenant.status_changed' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [tenantId],
      );
      expect(row.details).toMatchObject({ from: 'active', to: 'paused', reason: 'trial_ended' });
    });

    it('learners (and instructors) cannot sign in; the message says why', async () => {
      const res = await login(LEARNER.email, LEARNER.password).expect(403);
      expect(code(res)).toBe('TENANT_PAUSED');
      expect(res.body.message).toBe('This workspace is paused. Please contact your company admin.');
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(code(await login('teacher@wsone.test', 'Teacher@12345').expect(403))).toBe('TENANT_PAUSED');
    });

    it("a learner's open session stops working, and renewal is refused", async () => {
      expect(code(await get('/api/v1/me', learnerCookie).expect(403))).toBe('TENANT_PAUSED');
      const renew = await http().post('/api/v1/auth/refresh').set('Host', hostFor(SUB)).set('Cookie', learnerCookie);
      expect(renew.status).toBe(403);
      expect(code(renew)).toBe('TENANT_PAUSED');
    });

    it('Google sign-in sends the learner back to the login page with the reason', async () => {
      jest.spyOn(GoogleAuthService.prototype as any, 'exchangeCode').mockResolvedValue({ email: LEARNER.email, sub: 'g-ws' });
      const res = await http()
        .get('/api/v1/auth/google/callback')
        .query({ code: 'abc', state: 's1' })
        .set('Host', hostFor(SUB))
        .set('Cookie', 'elevity_oauth_state=s1')
        .expect(302);
      expect(res.headers.location).toBe('/login?error=TENANT_PAUSED');
      expect((res.headers['set-cookie'] as unknown as string[]).some((c) => c.startsWith('elevity_auth='))).toBe(false);
    });

    it('accepting an invite is refused', async () => {
      const res = await http()
        .post(`/api/v1/invites/${inviteToken}/accept`)
        .set('Host', hostFor(SUB))
        .send({ password: 'Invited@12345', name: 'Invited' })
        .expect(403);
      expect(code(res)).toBe('TENANT_PAUSED');
    });

    it('the admin can sign in but only reach /me, sign-out and the workspace status', async () => {
      const fresh = cookieOf(await login(ADMIN.email, ADMIN.password).expect(200));
      await get('/api/v1/me', fresh).expect(200);
      expect(code(await get('/api/v1/users', fresh).expect(403))).toBe('TENANT_PAUSED_ADMIN');
      expect(code(await get('/api/v1/users', adminCookie).expect(403))).toBe('TENANT_PAUSED_ADMIN');

      const status = await get('/api/v1/workspace-status', fresh).expect(200);
      expect(status.body).toMatchObject({ status: 'paused', pauseReason: 'trial_ended', billingUrl: expect.any(String) });
      expect(Math.abs(new Date(status.body.deletesAt).getTime() - (Date.now() + 30 * DAY))).toBeLessThan(120_000);
    });

    it('central sign-in: hidden for the learner (with the reason), shown to the admin marked paused', async () => {
      const learner = await central(LEARNER.email, LEARNER.password).expect(403);
      expect(code(learner)).toBe('TENANT_PAUSED');
      const admin = await central(ADMIN.email, ADMIN.password).expect(200);
      expect(admin.body).toMatchObject({ multiTenant: false, subdomain: SUB, status: 'paused' });
      await http()
        .post('/api/v1/auth/exchange')
        .set('Host', hostFor(SUB))
        .send({ exchangeToken: admin.body.exchangeToken })
        .expect(200);
    });

    it('public certificate verification still answers (not blocked by the pause)', async () => {
      const res = await http().get('/api/v1/verify/CERT-DOES-NOT-EXIST/data').set('Host', hostFor(SUB));
      expect(['TENANT_PAUSED', 'TENANT_PAUSED_ADMIN']).not.toContain(code(res));
    });

    it('reactivating restores access for everyone', async () => {
      await setStatus({ status: 'active' }).expect(200);
      await login(LEARNER.email, LEARNER.password).expect(200);
      await get('/api/v1/users', adminCookie).expect(200);
      const [t] = await ds.query(`SELECT paused_at, pause_reason FROM public.tenants WHERE id = $1`, [tenantId]);
      expect(t).toEqual({ paused_at: null, pause_reason: null });
    });
  });

  // ---------------------------------------------------------------------------
  describe('suspended', () => {
    afterAll(() => setStatus({ status: 'active' }).expect(200));

    it('needs a reason', async () => {
      await setStatus({ status: 'suspended' }).expect(400);
    });

    it('blocks everyone, the admin too, including open sessions and central sign-in', async () => {
      const adminCookie = cookieOf(await login(ADMIN.email, ADMIN.password).expect(200));
      await setStatus({ status: 'suspended', reason: 'Chargeback under review' }).expect(200);

      const res = await login(ADMIN.email, ADMIN.password).expect(403);
      expect(code(res)).toBe('TENANT_SUSPENDED');
      expect(res.body.message).toBe('This workspace is suspended. Contact ElevityHub support.');
      expect(code(await get('/api/v1/me', adminCookie).expect(403))).toBe('TENANT_SUSPENDED');
      expect(code(await central(ADMIN.email, ADMIN.password).expect(403))).toBe('TENANT_SUSPENDED');
    });
  });

  // ---------------------------------------------------------------------------
  describe('other statuses', () => {
    afterEach(async () => {
      await ds.query(`UPDATE public.tenants SET status = 'active', expires_at = NULL WHERE id = $1`, [tenantId]);
    });

    it('old read_only counts as paused', async () => {
      await ds.query(`UPDATE public.tenants SET status = 'read_only' WHERE id = $1`, [tenantId]);
      expect(code(await login(LEARNER.email, LEARNER.password).expect(403))).toBe('TENANT_PAUSED');
    });

    it('an expired sandbox / demo counts as paused', async () => {
      await ds.query(`UPDATE public.tenants SET expires_at = now() - interval '1 hour' WHERE id = $1`, [tenantId]);
      expect(code(await login(LEARNER.email, LEARNER.password).expect(403))).toBe('TENANT_PAUSED');
    });

    it('trial and grace allow full access and report their end dates', async () => {
      const ends = new Date(Date.now() + 5 * DAY).toISOString();
      await setStatus({ status: 'trial', endsAt: ends }).expect(200);
      const learner = cookieOf(await login(LEARNER.email, LEARNER.password).expect(200));
      expect((await get('/api/v1/workspace-status', learner).expect(200)).body).toMatchObject({ status: 'trial', trialEndsAt: ends });

      await setStatus({ status: 'grace' }).expect(200);
      const admin = cookieOf(await login(ADMIN.email, ADMIN.password).expect(200));
      await get('/api/v1/users', admin).expect(200);
      const grace = (await get('/api/v1/workspace-status', admin).expect(200)).body;
      expect(grace.status).toBe('grace');
      expect(Math.abs(new Date(grace.graceEndsAt).getTime() - (Date.now() + 3 * DAY))).toBeLessThan(120_000);
    });

    it('a wrong pause reason is refused', async () => {
      await setStatus({ status: 'paused', reason: 'because' }).expect(400);
    });
  });
});
