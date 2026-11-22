// test/e2e/role-change.e2e-spec.ts
//
// SEC46: roles in the sign-in token can be up to an hour old, so every request is decided
// on the person's roles as they are now. Written as the attack: an admin who was demoted
// keeps using the sign-in they already have.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('A role change takes effect on the next request (SEC46)', () => {
  let app: NestExpressApplication;
  const SUB = 'roleco';
  const ADMIN = { email: 'admin@roleco.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    as(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof as>;

  const person = async (tag: string, roles: string[]) => {
    const email = `${tag}@roleco.test`;
    const made = await admin.post('/api/v1/users', { email, name: tag, roles, password: PW, mustChangePassword: false }).expect(201);
    return { id: made.body.id as string, client: await signIn(email, PW) };
  };
  const setRoles = (id: string, roles: string[]) => admin.patch(`/api/v1/users/${id}`, { roles }).expect(200);

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Role Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('R-01 a demoted admin loses admin access at once, with the sign-in they already have', async () => {
    const p = await person('demoted', ['tenant_admin', 'learner']);
    await p.client.get('/api/v1/users').expect(200);
    await setRoles(p.id, ['learner']);
    await p.client.get('/api/v1/users').expect(403);
    await p.client.get('/api/v1/me').expect(200); // still signed in as a learner
  });

  it('R-02 a new admin gets admin access without signing in again', async () => {
    const p = await person('promoted', ['learner']);
    await p.client.get('/api/v1/users').expect(403);
    await setRoles(p.id, ['tenant_admin', 'learner']);
    await p.client.get('/api/v1/users').expect(200);
  });

  it('R-03 a removed instructor cannot create courses any more', async () => {
    const p = await person('teacher', ['instructor', 'learner']);
    await p.client.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Mine', short_description: 'x' }).expect(201);
    await setRoles(p.id, ['learner']);
    await p.client.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Mine again', short_description: 'x' }).expect(403);
  });
});
