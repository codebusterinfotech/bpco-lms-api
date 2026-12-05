// test/e2e/course-owner-op196.e2e-spec.ts
//
// OP196: making a collaborator the course owner removes their collaborator row (an owner is never
// also a collaborator; adding the owner as a collaborator is already refused with user_is_owner).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Owner change and collaborators (OP196)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'owner196';
  const ADMIN = { email: 'admin@owner196.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Owner Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('O-01 a collaborator made owner is no longer listed as a collaborator', async () => {
    const instId = (await admin.post('/api/v1/users', { email: 'ian@owner196.test', name: 'Ian Instructor', roles: ['learner', 'instructor'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'O01 course', short_description: 'x' }).expect(201)).body;
    await admin.post(`/api/v1/admin/courses/${course.id}/collaborators`, { user_id: instId }).expect(201);

    const res = await admin.patch(`/api/v1/admin/courses/${course.id}/owner`, { owner_id: instId }).expect(200);
    expect(res.body.owner.id).toBe(instId);
    const list = (await admin.get(`/api/v1/admin/courses/${course.id}/collaborators`).expect(200)).body;
    expect(list.owner.id).toBe(instId);
    expect(list.collaborators.map((c: { id: string }) => c.id)).not.toContain(instId);
    const rows = await ds.query(`SELECT 1 FROM "tenant_${SUB}".course_collaborators WHERE course_id = $1 AND user_id = $2`, [course.id, instId]);
    expect(rows).toHaveLength(0);
  });
});
