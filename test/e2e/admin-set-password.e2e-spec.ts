// test/e2e/admin-set-password.e2e-spec.ts
//
// BP-1.3 / DEC-21 + DEC-23: admin-set passwords, "must change password at first
// sign-in" and the import sheet. Covers docs/design/BP-1.3-admin-set-passwords.md §6.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { GoogleAuthService } from '../../src/modules/auth/services/google-auth.service';
import { cookiesFrom, createTestApp, hostFor, googleRoundTrip, exchangeFrom } from './helpers';

describe('Admin-set passwords and import (BP-1.3)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let identities: IdentityService;
  let provisioning: TenantProvisioningService;
  const sentMail: MailMessage[] = [];

  const ONE = 'aspone';
  const TWO = 'asptwo';
  const ADMIN = { email: 'admin@aspone.test', password: 'Admin@12345' };
  const OTHER_ADMIN = { email: 'admin@asptwo.test', password: 'Other@12345' };

  const http = () => request(app.getHttpServer());
  const cookieOf = (res: request.Response) => cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  const login = (sub: string, email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password });
  const as = (sub: string, cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(sub)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
  });
  let admin: ReturnType<typeof as>;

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

  /** Adds an active person with a login to a workspace (test shortcut). */
  const addMember = async (sub: string, email: string, password: string) => {
    const { identity } = await identities.findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [sub]);
    const [u] = await ds.query(
      `INSERT INTO "tenant_${sub}".users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, 'Member', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    await ds.query(`INSERT INTO "tenant_${sub}".user_roles (user_id, role) VALUES ($1, 'learner')`, [u.id]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), t.id, u.id, identity.id],
    );
    return u.id as string;
  };

  const mustChangeFlag = async (email: string): Promise<boolean> =>
    (await ds.query(`SELECT must_change_password FROM public.identities WHERE email_hash = $1`, [emailHash(email)]))[0]
      .must_change_password;
  const userRow = async (sub: string, email: string) =>
    (await ds.query(`SELECT id, status FROM "tenant_${sub}".users WHERE email_hash = $1`, [emailHash(email)]))[0];
  const mailTo = (to: string) => sentMail.filter((m) => m.to === to);
  const waitForMail = async (to: string, count = 1) => {
    for (let i = 0; i < 50 && mailTo(to).length < count; i++) await new Promise((r) => setTimeout(r, 20));
    return mailTo(to);
  };
  const auditDetails = async (sub: string, action: string) =>
    (await ds.query(`SELECT details FROM "tenant_${sub}".audit_logs WHERE action = $1 ORDER BY created_at`, [action]))
      .map((r: { details: unknown }) => r.details);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    identities = app.get(IdentityService);
    provisioning = app.get(TenantProvisioningService);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    await provision(ONE, ADMIN.email, ADMIN.password);
    await provision(TWO, OTHER_ADMIN.email, OTHER_ADMIN.password);
    admin = as(ONE, cookieOf(await login(ONE, ADMIN.email, ADMIN.password).expect(200)));
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---------------------------------------------------------------------------
  describe('add a person with a password', () => {
    const P = { email: 'new.person@aspone.test', password: 'Temp@12345' };

    it('creates an active member, no invite, and an "account ready" email without the password', async () => {
      const res = await admin
        .post('/api/v1/users', { email: P.email, name: 'New Person', roles: ['learner'], password: P.password })
        .expect(201);
      expect(res.body.passwordSet).toBe(true);
      expect(res.body.existingAccount).toBe(false);
      expect((await userRow(ONE, P.email)).status).toBe('active');
      expect(await mustChangeFlag(P.email)).toBe(true);

      const mails = mailTo(P.email);
      expect(mails).toHaveLength(1);
      expect(mails[0].subject).toMatch(/account is ready/i);
      expect(mails[0].text).toContain(`${ONE}.`);
      expect(mails[0].text + mails[0].html).not.toContain(P.password);

      const [details] = await auditDetails(ONE, 'user.created_with_password');
      expect(details).toMatchObject({ mustChangePassword: true, source: 'manual' });
      expect(JSON.stringify(details)).not.toContain(P.password);
    });

    let cookie = '';
    it('sign-in says the password must be changed, and the API blocks everything else', async () => {
      const res = await login(ONE, P.email, P.password).expect(200);
      expect(res.body.passwordChangeRequired).toBe(true);
      cookie = cookieOf(res);
      const me = await as(ONE, cookie).get('/api/v1/me').expect(200);
      expect(me.body.passwordChangeRequired).toBe(true);
      const blocked = await as(ONE, cookie).patch('/api/v1/me', { mobile: '9999999999' }).expect(403);
      expect(blocked.body.code ?? blocked.body.error?.code).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
    });

    it('changing the password clears the flag and unblocks the same session', async () => {
      await as(ONE, cookie)
        .post('/api/v1/me/change-password', { currentPassword: P.password, newPassword: 'Mine@12345' })
        .expect(204);
      expect(await mustChangeFlag(P.email)).toBe(false);
      await as(ONE, cookie).patch('/api/v1/me', { mobile: '9999999999' }).expect(200);
      const me = await as(ONE, cookie).get('/api/v1/me').expect(200);
      expect(me.body.passwordChangeRequired).toBe(false);
    });

    it('"must change" can be switched off', async () => {
      const email = 'no.change@aspone.test';
      await admin
        .post('/api/v1/users', { email, name: 'No Change', roles: ['learner'], password: 'Temp@12345', mustChangePassword: false })
        .expect(201);
      const res = await login(ONE, email, 'Temp@12345').expect(200);
      expect(res.body.passwordChangeRequired).toBe(false);
    });

    it('an email that already has an ElevityHub login keeps its password and gets the normal invite', async () => {
      const email = 'shared@asptwo.test';
      await addMember(TWO, email, 'Shared@12345');
      const res = await admin
        .post('/api/v1/users', { email, name: 'Shared', roles: ['learner'], password: 'Admin@99999' })
        .expect(201);
      expect(res.body.existingAccount).toBe(true);
      expect(res.body.passwordSet).toBe(false);
      expect((await userRow(ONE, email)).status).toBe('pending_invite');
      expect(mailTo(email).at(-1)!.subject).toMatch(/invited/i);
      await login(TWO, email, 'Shared@12345').expect(200);
      await login(TWO, email, 'Admin@99999').expect(401);
      expect(await mustChangeFlag(email)).toBe(false);
    });

    it('a weak password is refused', async () => {
      await admin
        .post('/api/v1/users', { email: 'weak@aspone.test', name: 'Weak', roles: ['learner'], password: 'short1' })
        .expect(400);
      await admin
        .post('/api/v1/users', { email: 'weak@aspone.test', name: 'Weak', roles: ['learner'], password: 'onlyletters' })
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('set a password for an existing member', () => {
    it('active member: signs them out, emails them (no password), new password works with "must change"', async () => {
      const email = 'member@aspone.test';
      const id = await addMember(ONE, email, 'Old@12345');
      const oldCookie = cookieOf(await login(ONE, email, 'Old@12345').expect(200));

      const detail = await admin.get(`/api/v1/users/${id}`).expect(200);
      expect(detail.body.canSetPassword).toBe(true);

      const res = await admin.post(`/api/v1/users/${id}/set-password`, { password: 'Fresh@12345' }).expect(200);
      expect(res.body).toEqual({ passwordSet: true, mustChangePassword: true, activated: false });

      await as(ONE, oldCookie).get('/api/v1/me').expect(401);
      const mail = mailTo(email).at(-1)!;
      expect(mail.subject).toMatch(/changed by your administrator/i);
      expect(mail.text + mail.html).not.toContain('Fresh@12345');
      await login(ONE, email, 'Old@12345').expect(401);
      const fresh = await login(ONE, email, 'Fresh@12345').expect(200);
      expect(fresh.body.passwordChangeRequired).toBe(true);
      expect(await auditDetails(ONE, 'user.password_set_by_admin')).toHaveLength(1);
    });

    it('pending invite: becomes active, the invite link stops working, "account ready" email', async () => {
      const email = 'pending@aspone.test';
      const created = await admin.post('/api/v1/users', { email, name: 'Pending', roles: ['learner'] }).expect(201);
      const invite = mailTo(email).at(-1)!;
      const token = invite.text.match(/token=([A-Za-z0-9_-]+)/)![1];

      const res = await admin
        .post(`/api/v1/users/${created.body.id}/set-password`, { password: 'Fresh@12345', mustChangePassword: false })
        .expect(200);
      expect(res.body.activated).toBe(true);
      expect((await userRow(ONE, email)).status).toBe('active');
      expect(mailTo(email).at(-1)!.subject).toMatch(/account is ready/i);

      const accept = await http()
        .post(`/api/v1/invites/${token}/accept`)
        .set('Host', hostFor(ONE))
        .send({ password: 'Other@12345', name: 'Pending' });
      expect(accept.status).toBeGreaterThanOrEqual(400);
      const ok = await login(ONE, email, 'Fresh@12345').expect(200);
      expect(ok.body.passwordChangeRequired).toBe(false);
    });

    it('a person in another workspace too: refused, only the reset link is offered', async () => {
      const email = 'two.places@aspone.test';
      const id = await addMember(ONE, email, 'Two@12345');
      await addMember(TWO, email, 'Two@12345');
      const detail = await admin.get(`/api/v1/users/${id}`).expect(200);
      expect(detail.body.canSetPassword).toBe(false);
      const res = await admin.post(`/api/v1/users/${id}/set-password`, { password: 'Fresh@12345' }).expect(409);
      expect(res.body.code ?? res.body.error?.code).toBe('PASSWORD_SHARED_LOGIN');
      await login(TWO, email, 'Two@12345').expect(200);
    });

    it('a deactivated member: refused', async () => {
      const email = 'gone@aspone.test';
      const id = await addMember(ONE, email, 'Gone@12345');
      await admin.post(`/api/v1/users/${id}/deactivate`, {}).expect((r) => expect(r.status).toBeLessThan(300));
      const res = await admin.post(`/api/v1/users/${id}/set-password`, { password: 'Fresh@12345' }).expect(409);
      expect(res.body.code ?? res.body.error?.code).toBe('USER_DEACTIVATED');
    });
  });

  // ---------------------------------------------------------------------------
  describe('Google sign-in skips "must change" (DEC-21 Q3 b)', () => {
    it('a flagged person signing in with Google is not blocked', async () => {
      const email = 'google.flag@aspone.test';
      await admin.post('/api/v1/users', { email, name: 'G Flag', roles: ['learner'], password: 'Temp@12345' }).expect(201);
      jest
        .spyOn(GoogleAuthService.prototype as any, 'exchangeCode')
        .mockResolvedValue({ email, sub: 'google-sub-flag' });
      const back = await googleRoundTrip(app, { from: ONE });
      const res = await exchangeFrom(app, back.headers.location).expect(200);
      const cookie = cookieOf(res);
      expect(cookie).toContain('elevity_auth=');
      const me = await as(ONE, cookie).get('/api/v1/me').expect(200);
      expect(me.body.passwordChangeRequired).toBe(false);
      await as(ONE, cookie).patch('/api/v1/me', { mobile: '8888888888' }).expect(200);

      // The flag stays: a password sign-in is still asked to change it.
      const pw = await login(ONE, email, 'Temp@12345').expect(200);
      expect(pw.body.passwordChangeRequired).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  describe('import sheet', () => {
    const SHARED = 'imp.shared@asptwo.test';
    const rows = [
      /* 0 */ { name: 'Pass One', email: 'imp.pass@aspone.test', password: 'Sheet@12345', department: 'Sales', role: '' },
      /* 1 */ { name: 'Invite Two', email: 'IMP.Invite@aspone.test', department: 'sales', role: 'admin, instructor' },
      /* 2 */ { name: 'Shared Three', email: SHARED, password: 'Sheet@12345', department: 'ENGINEERING' },
      /* 3 */ { name: 'Already', email: ADMIN.email },
      /* 4 */ { name: 'Bad Email', email: 'not-an-email' },
      /* 5 */ { name: 'Weak', email: 'imp.weak@aspone.test', password: 'weak' },
      /* 6 */ { name: 'Odd Role', email: 'imp.role@aspone.test', role: 'boss' },
      /* 7 */ { name: 'Dupe', email: 'imp.pass@aspone.test' },
      /* 8 */ { name: '', email: 'imp.noname@aspone.test' },
      /* 9 */ { name: 'No Dept', email: 'imp.nodept@aspone.test', department: '   ' },
    ];
    const results = (body: { rows: Array<{ index: number; result: string }> }) =>
      body.rows.map((r) => `${r.index}:${r.result}`);

    beforeAll(async () => {
      await admin.post('/api/v1/departments', { name: 'Engineering' }).expect(201);
      await addMember(TWO, SHARED, 'Shared@12345');
    });

    it('dry run reports every row and the new department, and saves nothing', async () => {
      const res = await admin.post('/api/v1/users/import', { rows, dryRun: true }).expect(200);
      expect(results(res.body)).toEqual([
        '0:added_with_password',
        '1:invite_sent',
        '2:existing_login_invited',
        '3:skipped',
        '4:error',
        '5:error',
        '6:error',
        '7:error',
        '8:error',
        '9:invite_sent',
      ]);
      expect(res.body.newDepartments).toEqual([{ name: 'Sales', rows: 2 }]);
      expect(res.body.rows[2].department).toBe('Engineering');
      expect(res.body.rows[2].message).toMatch(/password not used/);
      expect(res.body.rows[7].message).toMatch(/row 2/);
      expect(res.body.rows[9].department).toBeNull();
      expect(await userRow(ONE, 'imp.pass@aspone.test')).toBeUndefined();
      expect(await ds.query(`SELECT 1 FROM "tenant_${ONE}".departments WHERE lower(name) = 'sales'`)).toHaveLength(0);
    });

    it('import saves good rows, creates "Sales" once, sends the right emails', async () => {
      const before = sentMail.length;
      const res = await admin.post('/api/v1/users/import', { rows }).expect(200);
      expect(results(res.body)).toEqual([
        '0:added_with_password',
        '1:invite_sent',
        '2:existing_login_invited',
        '3:skipped',
        '4:error',
        '5:error',
        '6:error',
        '7:error',
        '8:error',
        '9:invite_sent',
      ]);
      expect(res.body.counts).toEqual({
        added_with_password: 1,
        invite_sent: 2,
        existing_login_invited: 1,
        skipped: 1,
        error: 5,
      });

      const sales = await ds.query(`SELECT id, name, short_code FROM "tenant_${ONE}".departments WHERE lower(name) = 'sales'`);
      expect(sales).toEqual([expect.objectContaining({ name: 'Sales', short_code: null })]);
      const [{ n: salesPeople }] = await ds.query(
        `SELECT COUNT(*)::int n FROM "tenant_${ONE}".users WHERE department_id = $1 AND status <> 'deactivated'`, [sales[0].id]);
      expect(salesPeople).toBe(2);
      expect((await userRow(ONE, 'imp.pass@aspone.test')).status).toBe('active');
      expect(await mustChangeFlag('imp.pass@aspone.test')).toBe(true);
      expect((await userRow(ONE, 'imp.invite@aspone.test')).status).toBe('pending_invite');
      const roles = await ds.query(
        `SELECT r.role FROM "tenant_${ONE}".user_roles r JOIN "tenant_${ONE}".users u ON u.id = r.user_id
          WHERE u.email_hash = $1 ORDER BY r.role`,
        [emailHash('imp.invite@aspone.test')],
      );
      expect(roles.map((r: { role: string }) => r.role)).toEqual(['instructor', 'learner', 'tenant_admin']);
      await login(TWO, SHARED, 'Shared@12345').expect(200);

      expect((await waitForMail('imp.pass@aspone.test'))[0].subject).toMatch(/account is ready/i);
      expect((await waitForMail('imp.invite@aspone.test'))[0].subject).toMatch(/invited/i);
      expect((await waitForMail('imp.nodept@aspone.test'))[0].subject).toMatch(/invited/i);
      expect(sentMail.slice(before).some((m) => (m.text + m.html).includes('Sheet@12345'))).toBe(false);

      const [summary] = await auditDetails(ONE, 'users.import');
      expect(summary).toMatchObject({ newDepartments: ['Sales'] });
      expect(await auditDetails(ONE, 'department.created')).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'Sales', source: 'import' })]),
      );
      const all = await ds.query(`SELECT details::text AS d FROM "tenant_${ONE}".audit_logs`);
      expect(all.some((r: { d: string | null }) => r.d?.includes('Sheet@12345'))).toBe(false);
    });

    it('running the same sheet again only reports "skipped" for people already added', async () => {
      const res = await admin.post('/api/v1/users/import', { rows }).expect(200);
      expect(res.body.counts).toMatchObject({ added_with_password: 0, invite_sent: 0, existing_login_invited: 0, skipped: 5 });
      expect(await ds.query(`SELECT 1 FROM "tenant_${ONE}".departments WHERE lower(name) = 'sales'`)).toHaveLength(1);
    });

    it('more rows than the limit is refused', async () => {
      const many = Array.from({ length: 501 }, (_, i) => ({ name: `P${i}`, email: `p${i}@many.test` }));
      await admin.post('/api/v1/users/import', { rows: many, dryRun: true }).expect(400);
    });

    it('only a workspace admin can import', async () => {
      const email = 'imp.learner@aspone.test';
      await addMember(ONE, email, 'Learner@12345');
      const learner = as(ONE, cookieOf(await login(ONE, email, 'Learner@12345').expect(200)));
      await learner.post('/api/v1/users/import', { rows: [{ name: 'X', email: 'x@x.test' }], dryRun: true }).expect(403);
    });
  });
});
