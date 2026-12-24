// test/e2e/malformed-id-op264.e2e-spec.ts
//
// OP264: a malformed id in a link (not a uuid) made Postgres raise 22P02, which the global
// error filter did not recognise, so the API answered 500. It now answers 404, the same as
// a well-formed id that does not exist.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Malformed id in a link answers 404 (OP264)', () => {
  let app: NestExpressApplication;
  let cookie: string;

  const SUB = 'opmalid';
  const ADMIN = { email: 'admin@opmalid.test', password: 'Admin@12345' };
  const UNKNOWN = '00000000-0000-4000-8000-000000000000';

  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);

  beforeAll(async () => {
    app = await createTestApp();
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Malformed Id Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const res = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    await app.close();
  });

  const expectNotFound = (body: Record<string, unknown>) => {
    expect(body.code).toBe('not_found');
    expect(body.message).toBe('We could not find this item. The link may be wrong or out of date.');
    expect(JSON.stringify(body)).not.toMatch(/uuid|syntax/i);
  };

  it('OP264-E1 person detail (admin/users) with a malformed id answers 404', async () => {
    const res = await get('/api/v1/admin/users/not-a-uuid').expect(404);
    expectNotFound(res.body);
  });

  it('OP264-E2 person record (users) with a malformed id answers 404', async () => {
    const res = await get('/api/v1/users/not-a-uuid').expect(404);
    expectNotFound(res.body);
  });

  it('OP264-E3 course detail with a malformed id answers 404', async () => {
    const res = await get('/api/v1/admin/courses/not-a-uuid').expect(404);
    expectNotFound(res.body);
  });

  it('OP264-E4 a well-formed unknown id still answers 404 as before', async () => {
    await get(`/api/v1/admin/users/${UNKNOWN}`).expect(404);
    await get(`/api/v1/admin/courses/${UNKNOWN}`).expect(404);
  });
});
