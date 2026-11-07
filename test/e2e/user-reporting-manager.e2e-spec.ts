// test/e2e/user-reporting-manager.e2e-spec.ts
//
// LF48 part 1 (user 2026-11-08): the reporting manager can be set, changed and removed on Edit user,
// and set on Invite, with the same checks as the Users list bulk "Change manager": the manager must
// hold the Manager role and cannot be the person themself. Invite used to accept any user without
// the role check; Edit could not change it at all.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Reporting manager on Edit user and Invite (LF48)', () => {
  let app: NestExpressApplication;
  const SUB = 'reportmgr';
  const ADMIN = { email: 'admin@reportmgr.test', password: 'Admin@12345' };
  let cookie: string;
  const call = (method: 'get' | 'post' | 'patch', url: string, body?: object) =>
    request(app.getHttpServer())[method](`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const add = async (email: string, roles: string[], extra: object = {}) =>
    (await call('post', '/users', { email, name: email.split('@')[0], roles, password: 'Passw0rd!x', mustChangePassword: false, ...extra }).expect(201)).body;
  const codeOf = (res: request.Response) => res.body.code ?? res.body.error?.code;

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Report Mgr Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    cookie = cookiesFrom(
      (await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('M-01 Edit user sets, changes and removes the manager, with the bulk checks', async () => {
    const mgrA = await add('mgra@reportmgr.test', ['manager']);
    const mgrB = await add('mgrb@reportmgr.test', ['manager']);
    const plain = await add('plain@reportmgr.test', ['learner']);
    const person = await add('person@reportmgr.test', ['learner']);

    const set = await call('patch', `/users/${person.id}`, { managerId: mgrA.id }).expect(200);
    expect(set.body.manager?.id).toBe(mgrA.id);
    const changed = await call('patch', `/users/${person.id}`, { managerId: mgrB.id }).expect(200);
    expect(changed.body.manager?.id).toBe(mgrB.id);
    const removed = await call('patch', `/users/${person.id}`, { managerId: null }).expect(200);
    expect(removed.body.manager ?? null).toBeNull();

    expect(codeOf(await call('patch', `/users/${person.id}`, { managerId: plain.id }).expect(400))).toBe('manager_role_required');
    expect(codeOf(await call('patch', `/users/${mgrA.id}`, { managerId: mgrA.id }).expect(400))).toBe('manager_self');
  });

  it('M-03 the user detail names the departments the person heads (Edit user shows "Head of …")', async () => {
    const head = await add('head@reportmgr.test', ['learner']);
    const other = await add('other@reportmgr.test', ['learner']);
    await call('post', '/departments', { name: 'Sales', departmentHeadId: head.id }).expect(201);

    const h = (await call('get', `/users/${head.id}`).expect(200)).body;
    expect(h.headOfDepartments).toEqual([expect.objectContaining({ name: 'Sales' })]);
    const o = (await call('get', `/users/${other.id}`).expect(200)).body;
    expect(o.headOfDepartments).toEqual([]);
  });

  it('M-02 Invite sets a manager only when that person holds the Manager role', async () => {
    const mgr = await add('mgrc@reportmgr.test', ['manager']);
    const plain = await add('plain2@reportmgr.test', ['learner']);

    const ok = await add('new1@reportmgr.test', ['learner'], { managerId: mgr.id });
    expect(ok.manager?.id).toBe(mgr.id);

    const bad = await call('post', '/users', {
      email: 'new2@reportmgr.test', name: 'new2', roles: ['learner'], password: 'Passw0rd!x', mustChangePassword: false, managerId: plain.id,
    }).expect(400);
    expect(codeOf(bad)).toBe('manager_role_required');
  });
});
