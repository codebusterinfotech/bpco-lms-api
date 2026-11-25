// test/e2e/unproven-login.e2e-spec.ts
//
// SEC38: a password set by one workspace's admin, with no proof of the email, must
// not open another workspace. Written as the attack, step by step.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { emailHash } from '../../src/common/crypto/email-crypto';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Login with an unproven email (SEC38)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const sentMail: MailMessage[] = [];
  const ATT = 'upattacker';
  const TGT = 'uptarget';
  const ATT_ADMIN = { email: 'admin@upattacker.test', password: 'Attacker@123' };
  const TGT_ADMIN = { email: 'admin@uptarget.test', password: 'Target@12345' };
  const KNOWN = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const login = (sub: string, email: string, password: string) =>
    http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password });
  const as = (sub: string, cookie: string) => ({
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
    get: (url: string) => http().get(url).set('Host', hostFor(sub)).set('Cookie', cookie),
  });
  const signIn = async (sub: string, email: string, password: string) =>
    as(sub, cookiesFrom((await login(sub, email, password).expect(200)).headers['set-cookie'] as unknown as string[]));
  const provision = async (sub: string, email: string, password: string) =>
    app.get(TenantProvisioningService).provision({
      subdomain: sub,
      name: `${sub} Corp`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(password, 10),
    });
  const identity = async (email: string) =>
    (await ds.query(`SELECT * FROM public.identities WHERE email_hash = $1`, [emailHash(email)]))[0];
  const inviteToken = (to: string) =>
    [...sentMail].reverse().find((m) => m.to === to && /token=/.test(m.text))!.text.match(/token=([A-Za-z0-9_-]+)/)![1];

  let attacker: ReturnType<typeof as>;
  let target: ReturnType<typeof as>;

  /** The attacker adds a person with a known password. By default: with the victim's address by editing the email. */
  const preSeed = async (victim: string) => {
    const made = await attacker
      .post('/api/v1/users', { email: `seed.${victim}`, name: 'Seed', roles: ['learner'], password: KNOWN, mustChangePassword: false })
      .expect(201);
    await attacker.patch(`/api/v1/users/${made.body.id}`, { email: victim }).expect(200);
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    await provision(ATT, ATT_ADMIN.email, ATT_ADMIN.password);
    await provision(TGT, TGT_ADMIN.email, TGT_ADMIN.password);
    attacker = await signIn(ATT, ATT_ADMIN.email, ATT_ADMIN.password);
    target = await signIn(TGT, TGT_ADMIN.email, TGT_ADMIN.password);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('U-01 an admin-set email or password is marked as not proven', async () => {
    const victim = 'marked@victim.test';
    await preSeed(victim);
    expect((await identity(victim)).email_unproven).toBe(true);
  });

  it('U-02 the attack fails: the known password opens neither the target workspace nor the old one', async () => {
    const victim = 'ceo@victim.test';
    await preSeed(victim);
    await ds.query(`UPDATE public.identities SET totp_secret_enc = 'attacker', totp_enabled_at = now() WHERE email_hash = $1`, [emailHash(victim)]);

    const invited = await target.post('/api/v1/users', { email: victim, name: 'CEO', roles: ['tenant_admin'] }).expect(201);
    expect(invited.body.existingAccount).toBe(false);

    const pending = await login(TGT, victim, KNOWN);
    expect(pending.status).toBeGreaterThanOrEqual(400);
    expect(pending.body.code).not.toBe('AUTH_2FA_REQUIRED');

    const row = await identity(victim);
    expect(row.password_hash).toBeNull();
    expect(row.totp_secret_enc).toBeNull();
    expect(row.email_unproven).toBe(false);
    expect((await login(ATT, victim, KNOWN)).status).toBeGreaterThanOrEqual(400);
  });

  it('U-03 the real owner joins through the invite with a new password, and only that works', async () => {
    const victim = 'owner@victim.test';
    await preSeed(victim);
    await target.post('/api/v1/users', { email: victim, name: 'Owner', roles: ['tenant_admin'] }).expect(201);

    const token = inviteToken(victim);
    const preview = await http().get(`/api/v1/invites/${token}`).set('Host', hostFor(TGT)).expect(200);
    expect(preview.body.invite.existingAccount).toBe(false);
    await http()
      .post(`/api/v1/invites/${token}/accept`)
      .set('Host', hostFor(TGT))
      .send({ password: 'OwnerNew@12345' })
      .expect((r) => expect([200, 201]).toContain(r.status));

    await login(TGT, victim, 'OwnerNew@12345').expect(200);
    expect((await login(TGT, victim, KNOWN)).status).toBeGreaterThanOrEqual(400);
  });

  it('U-04 a workspace bought through the portal takes the portal password, not the pre-seeded one', async () => {
    const victim = 'buyer@victim.test';
    await preSeed(victim);
    await provision('upbought', victim, 'Portal@12345');
    await login('upbought', victim, 'Portal@12345').expect(200);
    expect((await login('upbought', victim, KNOWN)).status).toBe(401);
  });

  it('U-05 anyone invited but not yet accepted cannot sign in with a password, even a real one', async () => {
    const person = 'proven.person@upattacker.test';
    await attacker.post('/api/v1/users', { email: person, name: 'Proven', roles: ['learner'], password: KNOWN, mustChangePassword: false }).expect(201);
    await ds.query(`UPDATE public.identities SET email_unproven = false WHERE email_hash = $1`, [emailHash(person)]);
    await target.post('/api/v1/users', { email: person, name: 'Proven', roles: ['learner'] }).expect(201);

    const res = await login(TGT, person, KNOWN).expect(403);
    expect(res.body.code).toBe('AUTH_INVITE_PENDING');
  });

  it('U-06 a proven login keeps its password when it joins another workspace', async () => {
    const person = 'keeps.password@upattacker.test';
    await attacker.post('/api/v1/users', { email: person, name: 'Keeps', roles: ['learner'], password: KNOWN, mustChangePassword: false }).expect(201);
    await http().post('/api/v1/auth/forgot-password').set('Host', hostFor(ATT)).send({ email: person }).expect((r) => expect(r.status).toBeLessThan(300));
    for (let i = 0; i < 50 && !sentMail.some((m) => m.to === person && /reset-password/.test(m.text)); i++) await new Promise((r) => setTimeout(r, 20));
    const reset = sentMail.filter((m) => m.to === person && /reset-password/.test(m.text)).at(-1)!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
    await http().post('/api/v1/auth/reset-password').set('Host', hostFor(ATT)).send({ token: reset, newPassword: 'Proved@12345' }).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await identity(person)).email_unproven).toBe(false);

    await target.post('/api/v1/users', { email: person, name: 'Keeps', roles: ['learner'] }).expect(201);
    await login(ATT, person, 'Proved@12345').expect(200);
    expect((await identity(person)).password_hash).not.toBeNull();
  });

  // SEC81: clearing an admin-set login must also end the sessions opened with it; otherwise a kept
  // session switches into the workspace the real owner joins or buys later.
  const tenantId = async (sub: string) => (await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [sub]))[0].id as string;
  const heldSession = async (email: string) => {
    const held = await signIn(ATT, email, KNOWN);
    await held.get('/api/v1/auth/my-workspaces').expect(200);
    return held;
  };

  it('U-07 a session kept from the admin-set login cannot switch into the workspace the owner joins by invite', async () => {
    const victim = 'held.invite@victim.test';
    await preSeed(victim);
    const held = await heldSession(victim);

    await target.post('/api/v1/users', { email: victim, name: 'Owner', roles: ['tenant_admin'] }).expect(201);
    await http()
      .post(`/api/v1/invites/${inviteToken(victim)}/accept`)
      .set('Host', hostFor(TGT))
      .send({ password: 'HeldOwner@12345' })
      .expect((r) => expect([200, 201]).toContain(r.status));

    const sw = await held.post('/api/v1/auth/switch-workspace', { tenantId: await tenantId(TGT) });
    expect(sw.status).toBe(401);
    expect(sw.body.exchangeToken).toBeUndefined();
    await held.get('/api/v1/auth/my-workspaces').expect(401);
  });

  it('U-08 a session kept from the admin-set login cannot switch into a workspace the owner buys', async () => {
    const victim = 'held.buyer@victim.test';
    await preSeed(victim);
    const held = await heldSession(victim);

    await provision('upbought2', victim, 'Portal@12345');

    const sw = await held.post('/api/v1/auth/switch-workspace', { tenantId: await tenantId('upbought2') });
    expect(sw.status).toBe(401);
    expect(sw.body.exchangeToken).toBeUndefined();
  });

  it('U-09 a proven login keeps its open sessions when it joins another workspace', async () => {
    const person = 'keeps.session@upattacker.test';
    await attacker.post('/api/v1/users', { email: person, name: 'Keeps', roles: ['learner'], password: KNOWN, mustChangePassword: false }).expect(201);
    await ds.query(`UPDATE public.identities SET email_unproven = false WHERE email_hash = $1`, [emailHash(person)]);
    const open = await heldSession(person);

    await target.post('/api/v1/users', { email: person, name: 'Keeps', roles: ['learner'] }).expect(201);
    await open.get('/api/v1/auth/my-workspaces').expect(200);
  });
});
