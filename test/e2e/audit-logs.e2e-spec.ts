// test/e2e/audit-logs.e2e-spec.ts
//
// LMS admin Audit log (user 2026-10-29): read a workspace's own audit_logs, admins only.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cookiesFrom, createTestApp, hostFor } from './helpers';
import { MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';

const SUB = 'auditco';
const OTHER = 'auditother';
const ADMIN = { email: 'admin@auditco.test', password: 'Admin@12345' };
const OTHER_ADMIN = { email: 'admin@auditother.test', password: 'Admin@12345' };

describe('Audit log (LMS admin)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let cookie = '';
  let otherCookie = '';
  const http = () => request(app.getHttpServer());
  const get = (query: object = {}, as = cookie, sub = SUB) =>
    http().get('/api/v1/admin/audit-logs').query(query).set('Host', hostFor(sub)).set('Cookie', as);
  const signIn = async (sub: string, who: { email: string; password: string }) =>
    cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send(who).expect(200)).headers['set-cookie'] as unknown as string[]);
  const newWorkspace = async (subdomain: string, email: string, password: string) =>
    app.get(TenantProvisioningService).provision({
      subdomain, name: subdomain, kind: 'paid', authMode: 'both',
      firstAdminEmail: email, firstAdminName: 'Asha Admin', firstAdminPasswordHash: await bcrypt.hash(password, 10),
    });

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    await newWorkspace(SUB, ADMIN.email, ADMIN.password);
    await newWorkspace(OTHER, OTHER_ADMIN.email, OTHER_ADMIN.password);
    cookie = await signIn(SUB, ADMIN);
    otherCookie = await signIn(OTHER, OTHER_ADMIN);
    await http().post('/api/v1/departments').set('Host', hostFor(SUB)).set('Cookie', cookie).send({ name: 'Audit Sales' }).expect(201);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('AU-01 shows who did what, with paging', async () => {
    const res = await get({ page_size: 1 }).expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ action: expect.stringContaining('department'), category: 'department', actor: 'Asha Admin', entity_label: 'Audit Sales' });
    expect(res.body.pagination).toMatchObject({ page: 1, page_size: 1, });
  });

  it('AU-06 a new row saves the IP address and browser; the workspace gets the device, never the IP (OP71, DEC-186)', async () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
    await http().post('/api/v1/departments').set('Host', hostFor(SUB)).set('Cookie', cookie)
      .set('User-Agent', ua).set('X-Forwarded-For', '203.0.113.9').send({ name: 'Audit IP' }).expect(201);
    const [saved] = await app.get(DataSource).query(`SELECT ip_address, user_agent FROM "tenant_${SUB}".audit_logs WHERE entity_label = 'Audit IP'`);
    expect(saved).toMatchObject({ user_agent: ua, ip_address: '203.0.113.9' });
    const [row] = (await get({ q: 'audit ip' }).expect(200)).body.data;
    expect(row.device).toBe('Chrome on Windows');
    expect(row).not.toHaveProperty('ip_address');
    expect(row).not.toHaveProperty('user_agent');
  });

  it('AU-02 filters: category, search, dates; a % in the search is plain text', async () => {
    expect((await get({ category: 'department' }).expect(200)).body.data.length).toBeGreaterThan(0);
    expect((await get({ category: 'quiz' }).expect(200)).body.data).toEqual([]);
    expect((await get({ q: 'audit sales' }).expect(200)).body.data).toHaveLength(1);
    expect((await get({ q: '%' }).expect(200)).body.data).toEqual([]);
    expect((await get({ to: '2020-01-01' }).expect(200)).body.data).toEqual([]);
    const today = new Date().toISOString().slice(0, 10);
    expect((await get({ from: today, to: today }).expect(200)).body.data.length).toBeGreaterThan(0);
    await get({ category: 'nonsense' }).expect(400);
    await get({ page_size: 1000 }).expect(400);
  });

  it('AU-03 only this workspace’s rows', async () => {
    expect((await get({ q: 'audit sales' }, otherCookie, OTHER).expect(200)).body.data).toEqual([]);
  });

  it('AU-04 a person without the admin role, or nobody signed in, is refused', async () => {
    await get({}, '').expect(401);
    const db = `"tenant_${SUB}"`;
    const [{ id }] = await ds.query(`SELECT id FROM ${db}.users WHERE name = 'Asha Admin'`);
    await ds.query(`DELETE FROM ${db}.user_roles WHERE user_id = $1 AND role = 'tenant_admin'`, [id]);
    await get({}, await signIn(SUB, ADMIN)).expect(403);
    await ds.query(`INSERT INTO ${db}.user_roles (user_id, role) VALUES ($1, 'tenant_admin')`, [id]);
    cookie = await signIn(SUB, ADMIN);
  });

  it('AU-05 a secret saved by mistake is never returned', async () => {
    await ds.query(
      `INSERT INTO "tenant_${SUB}".audit_logs (action, category, entity_label, details) VALUES ('user.secret_test', 'user', 'secret-test', $1)`,
      [JSON.stringify({ password: 'Hunter2!', nested: { apiKey: 'abc123' }, name: 'Kept' })],
    );
    const res = await get({ q: 'secret-test' }).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/Hunter2|abc123/);
    expect(res.body.data[0].details.name).toBe('Kept');
  });
});
