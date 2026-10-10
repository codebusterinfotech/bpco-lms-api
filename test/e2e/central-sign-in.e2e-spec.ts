// test/e2e/central-sign-in.e2e-spec.ts
//
// BP-2.3 / DEC-20, DEC-23: the common sign-in on app. Forgot password with no
// workspace in the address, the last workspace remembered (Q1 a) and "Switch
// workspace". Covers docs/design/BP-2.3-common-learner-sign-in.md §3 (API).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor } from './helpers';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';

const CENTRAL = 'localhost';
const PERSON = { email: 'multi@central.test', password: 'Multi@12345' };
// Admin in csa; learner in csb and csd; learner in csc, which is paused.
const SUBS = { a: 'csa', b: 'csb', c: 'csc', d: 'csd' } as const;

describe('Common sign-in on app. (BP-2.3)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  const ids: Record<string, string> = {};
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const central = (email: string, password: string, extra: object = {}) =>
    http().post('/api/v1/auth/central-login').set('Host', CENTRAL).send({ email, password, ...extra });
  const login = (sub: string, email: string, password: string, extra: object = {}) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password, ...extra });
  const exchange = (sub: string, token: string) =>
    http().post('/api/v1/auth/exchange').set('Host', hostFor(sub)).send({ exchangeToken: token });
  const cookieOf = (res: request.Response) => cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  const tokenIn = (url: string) => new URL(url).searchParams.get('exchange')!;
  const mailTo = (email: string) => sentMail.filter((m) => m.to === email);
  const lastTenant = async () =>
    (await ds.query(`SELECT last_tenant_id FROM public.identities WHERE email_hash = $1`, [emailHash(PERSON.email)]))[0].last_tenant_id;

  const addMember = async (sub: string, email: string, password: string, roles: string[]) => {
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
      [emailHash(email), encryptEmail(email), ids[sub], u.id, identity.id],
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
    for (const sub of Object.values(SUBS)) {
      const t = await provisioning.provision({
        subdomain: sub,
        name: `Company ${sub.toUpperCase()}`,
        kind: 'paid',
        firstAdminEmail: sub === SUBS.a ? PERSON.email : `admin@${sub}.test`,
        firstAdminName: 'Admin',
        firstAdminPasswordHash: await bcrypt.hash(sub === SUBS.a ? PERSON.password : 'Admin@12345', 10),
      });
      ids[sub] = t.id;
    }
    for (const sub of [SUBS.b, SUBS.c, SUBS.d]) await addMember(sub, PERSON.email, PERSON.password, ['learner']);
    await ds.query(`UPDATE public.tenants SET status = 'paused', paused_at = now(), pause_reason = 'payment_due' WHERE id = $1`, [ids[SUBS.c]]);
    // A login with no active workspace at all.
    const { identity } = await identities.findOrCreate(ds.manager, 'gone@central.test', await bcrypt.hash('Gone@12345', 10));
    expect(identity.id).toBeDefined();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('forgot password on app. (DEC-23 rule 4)', () => {
    it('sends one reset link to app.; same answer for unknown emails and logins with no workspace', async () => {
      const res = await http().post('/api/v1/auth/forgot-password').set('Host', CENTRAL).send({ email: PERSON.email }).expect(200);
      const generic = res.body.message;
      const mails = mailTo(PERSON.email);
      expect(mails).toHaveLength(1);
      expect(mails[0].text).toMatch(/https:\/\/app\.[^/\s]+\/reset-password\?token=[A-Za-z0-9_-]+/);

      const unknown = await http().post('/api/v1/auth/forgot-password').set('Host', CENTRAL).send({ email: 'nobody@central.test' }).expect(200);
      expect(unknown.body.message).toBe(generic);
      await http().post('/api/v1/auth/forgot-password').set('Host', CENTRAL).send({ email: 'gone@central.test' }).expect(200);
      expect(mailTo('nobody@central.test')).toHaveLength(0);
      expect(mailTo('gone@central.test')).toHaveLength(0);
    });

    it('the reset on app. sets one new password for every workspace', async () => {
      const token = mailTo(PERSON.email).at(-1)!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
      await http().post('/api/v1/auth/reset-password').set('Host', CENTRAL).send({ token, newPassword: 'Fresh@12345' }).expect(200);
      await central(PERSON.email, PERSON.password).expect(401);
      await login(SUBS.b, PERSON.email, 'Fresh@12345').expect(200);
      // Back to the original password for the rest of the suite.
      await identities.setPassword(
        (await identities.findByEmail(PERSON.email))!.id,
        await bcrypt.hash(PERSON.password, 10),
        'user_revoked',
      );
    });

    it('on a workspace address the link still points to that workspace', async () => {
      await http().post('/api/v1/auth/forgot-password').set('Host', hostFor(SUBS.b)).send({ email: PERSON.email }).expect(200);
      expect(mailTo(PERSON.email).at(-1)!.text).toMatch(/https:\/\/csb\.[^/\s]+\/admin\/reset-password\?token=/);
    });
  });

  // ---------------------------------------------------------------------------
  describe('last workspace remembered (Q1 a)', () => {
    it('no last workspace yet: the picker shows the open ones (paused learner workspace hidden)', async () => {
      await ds.query(`UPDATE public.identities SET last_tenant_id = NULL WHERE email_hash = $1`, [emailHash(PERSON.email)]);
      const res = await central(PERSON.email, PERSON.password).expect(200);
      expect(res.body.multiTenant).toBe(true);
      expect(res.body.tenants.map((t: { subdomain: string }) => t.subdomain).sort()).toEqual(['csa', 'csb', 'csd']);
    });

    it('entering a workspace saves it; the next app. sign-in goes straight there', async () => {
      const multi = await central(PERSON.email, PERSON.password).expect(200);
      const picked = await http()
        .post('/api/v1/auth/workspace-picker')
        .set('Host', CENTRAL)
        .send({ pickerToken: multi.body.pickerToken, tenantId: ids[SUBS.b] })
        .expect(200);
      await exchange(SUBS.b, picked.body.exchangeToken).expect(200);
      expect(await lastTenant()).toBe(ids[SUBS.b]);

      const next = await central(PERSON.email, PERSON.password).expect(200);
      expect(next.body).toMatchObject({ multiTenant: false, subdomain: 'csb' });
      await exchange(SUBS.b, next.body.exchangeToken).expect(200);
    });

    it('a sign-in on a workspace address also counts', async () => {
      await login(SUBS.d, PERSON.email, PERSON.password).expect(200);
      expect(await lastTenant()).toBe(ids[SUBS.d]);
      expect((await central(PERSON.email, PERSON.password).expect(200)).body.subdomain).toBe('csd');
    });

    it('last workspace no longer open: the picker shows again', async () => {
      await ds.query(`UPDATE public.tenants SET status = 'paused', paused_at = now(), pause_reason = 'payment_due' WHERE id = $1`, [ids[SUBS.d]]);
      try {
        const res = await central(PERSON.email, PERSON.password).expect(200);
        expect(res.body.multiTenant).toBe(true);
        expect(res.body.tenants.map((t: { subdomain: string }) => t.subdomain).sort()).toEqual(['csa', 'csb']);
      } finally {
        await ds.query(`UPDATE public.tenants SET status = 'active', paused_at = NULL, pause_reason = NULL WHERE id = $1`, [ids[SUBS.d]]);
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('switch workspace (DEC-23 rule 6)', () => {
    let cookieA = '';

    beforeAll(async () => {
      cookieA = cookieOf(await login(SUBS.a, PERSON.email, PERSON.password).expect(200));
    });

    it('lists the open workspaces with the current one marked', async () => {
      const res = await http().get('/api/v1/auth/my-workspaces').set('Host', hostFor(SUBS.a)).set('Cookie', cookieA).expect(200);
      const list = res.body.workspaces as Array<{ subdomain: string; current: boolean }>;
      expect(list.map((w) => w.subdomain).sort()).toEqual(['csa', 'csb', 'csd']);
      expect(list.find((w) => w.current)!.subdomain).toBe('csa');
    });

    it('gives a one-time link that signs in to the other workspace without a password', async () => {
      const res = await http()
        .post('/api/v1/auth/switch-workspace')
        .set('Host', hostFor(SUBS.a))
        .set('Cookie', cookieA)
        .send({ tenantId: ids[SUBS.b] })
        .expect(200);
      expect(res.body.url).toMatch(/^https:\/\/csb\.[^/]+\/auth\/callback\?exchange=/);
      const token = tokenIn(res.body.url);
      await exchange(SUBS.a, token).expect(401); // not valid on another workspace (and now used up)

      const again = await http()
        .post('/api/v1/auth/switch-workspace')
        .set('Host', hostFor(SUBS.a))
        .set('Cookie', cookieA)
        .send({ tenantId: ids[SUBS.b] })
        .expect(200);
      const jumped = await exchange(SUBS.b, tokenIn(again.body.url)).expect(200);
      expect(jumped.body.redirectTo).toBe('/');
      await exchange(SUBS.b, tokenIn(again.body.url)).expect(401); // single use
      expect(await lastTenant()).toBe(ids[SUBS.b]);
    });

    it('refuses a paused learner workspace, a stranger workspace and the current one', async () => {
      for (const target of [ids[SUBS.c], '00000000-0000-4000-8000-000000000000', ids[SUBS.a]]) {
        const res = await http()
          .post('/api/v1/auth/switch-workspace')
          .set('Host', hostFor(SUBS.a))
          .set('Cookie', cookieA)
          .send({ tenantId: target })
          .expect(404);
        expect(code(res)).toBe('RESOURCE_NOT_FOUND');
      }
    });

    it('keeps "Keep me signed in" unticked across the switch', async () => {
      const shortA = cookieOf(await login(SUBS.a, PERSON.email, PERSON.password, { keepSignedIn: false }).expect(200));
      const res = await http()
        .post('/api/v1/auth/switch-workspace')
        .set('Host', hostFor(SUBS.a))
        .set('Cookie', shortA)
        .send({ tenantId: ids[SUBS.d] })
        .expect(200);
      const jumped = await exchange(SUBS.d, tokenIn(res.body.url)).expect(200);
      const authLine = (jumped.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('elevity_auth='))!;
      expect(authLine).not.toMatch(/Max-Age|Expires/i);
    });

    it('needs a workspace session', async () => {
      await http().get('/api/v1/auth/my-workspaces').set('Host', hostFor(SUBS.a)).expect(401);
      await http().post('/api/v1/auth/switch-workspace').set('Host', hostFor(SUBS.a)).send({ tenantId: ids[SUBS.b] }).expect(401);
    });
  });
});
