// test/e2e/user-gender.e2e-spec.ts
//
// SW45 (user 2026-12-28): the admin gives a person's gender (male or female) on "Invite user" and
// on "Edit user". It may be left empty. The column users.gender is there since SW31.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('SW45 gender of a person', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'genderco';
  const HOST = hostFor(SUB);
  const ADMIN = { email: 'admin@genderco.test', password: 'Admin@12345' };
  let cookie = '';

  const call = (method: 'get' | 'post' | 'patch', url: string, body?: object) => {
    const r = request(app.getHttpServer())[method](`/api/v1${url}`).set('Host', HOST).set('Cookie', cookie);
    return body ? r.send(body) : r;
  };
  const add = (key: string, extra: object = {}) => call('post', '/users', { email: `${key}@genderco.test`, name: `Person ${key}`, roles: ['learner'], ...extra });
  const stored = async (id: string) => (await ds.query(`SELECT gender FROM "tenant_${SUB}".users WHERE id = $1`, [id]))[0].gender;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async () => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Gender Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Asha Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', HOST).send(ADMIN).expect(200);
    cookie = cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('USG-01 SW45: a person is added with a gender, or without one; the answer and the user page give it back', async () => {
    for (const gender of ['male', 'female']) {
      const made = (await add(gender, { gender }).expect(201)).body;
      expect(made.gender).toBe(gender);
      expect(await stored(made.id)).toBe(gender);
      expect((await call('get', `/users/${made.id}`).expect(200)).body.gender).toBe(gender);
    }
    const without = (await add('empty').expect(201)).body;
    expect(without.gender).toBeNull();
    expect(await stored(without.id)).toBeNull();
  });

  it('USG-02 SW45: the gender can be changed and taken away; a change of something else leaves it; the audit log names the field', async () => {
    const { id } = (await add('change', { gender: 'male' }).expect(201)).body;
    expect((await call('patch', `/users/${id}`, { gender: 'female' }).expect(200)).body.gender).toBe('female');
    const [row] = await ds.query(`SELECT details FROM "tenant_${SUB}".audit_logs WHERE action = 'user.profile_updated_admin' AND entity_id = $1`, [id]);
    expect(row.details.changedFields).toEqual(['gender']);
    expect((await call('patch', `/users/${id}`, { mobile: '123' }).expect(200)).body.gender).toBe('female');
    expect((await call('patch', `/users/${id}`, { gender: null }).expect(200)).body.gender).toBeNull();
    expect(await stored(id)).toBeNull();
  });

  it('USG-03 SW45: anything but male or female is refused and nobody is added', async () => {
    for (const gender of ['Male', 'other', '', 1]) await add('bad', { gender }).expect(400);
    const { id } = (await add('good', { gender: 'male' }).expect(201)).body;
    await call('patch', `/users/${id}`, { gender: 'm' }).expect(400);
    expect(await stored(id)).toBe('male');
    expect(Number((await ds.query(`SELECT count(*) FROM "tenant_${SUB}".users WHERE name = 'Person bad'`))[0].count)).toBe(0);
  });
});
