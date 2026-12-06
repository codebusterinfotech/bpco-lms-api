// test/e2e/learner-course-category-op191.e2e-spec.ts
//
// OP191 (batch 8, user 2026-12-06 a): the learner course reply sends the course's category, so
// the course page shows the same category line as the library cards. No category gives null.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Learner course reply sends the category (OP191)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'coursecat';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@coursecat.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let learner: { id: string; api: ReturnType<typeof client> };
  let categoryId = '';

  /** A one-lesson course in this category (null: none), the learner enrolled. Returns the enrolment id. */
  const enrolled = async (category: string | null) => {
    courseNo += 1;
    const c = await admin.post('/api/v1/admin/courses', { category_id: categoryId, title: `Cat ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${c.body.id}/modules`, { title: 'M' }).expect(201);
    await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'L', content_type: 'text' }).expect(201);
    // A category has been required since LF82; an older course can still have none.
    if (category === null) await ds.query(`UPDATE "${SCHEMA}".courses SET category_id = NULL WHERE id = $1`, [c.body.id]);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learner.id, c.body.id],
    );
    return e.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Course Cat Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    categoryId = (await admin.post('/api/v1/admin/categories', { name: 'Fire safety' }).expect(201)).body.id;
    const email = 'learner@coursecat.test';
    const id = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    learner = { id, api: await signIn(email, PW) };
  });

  afterAll(async () => {
    await app.close();
  });

  it('CC-01 a course with a category sends its id and name', async () => {
    const enrolmentId = await enrolled(categoryId);
    const body = (await learner.api.get(`/api/v1/learner/courses/${enrolmentId}`).expect(200)).body;
    expect(body.course.category).toEqual({ id: categoryId, name: 'Fire safety' });
  });

  it('CC-02 a course without a category sends category: null', async () => {
    const enrolmentId = await enrolled(null);
    const body = (await learner.api.get(`/api/v1/learner/courses/${enrolmentId}`).expect(200)).body;
    expect(body.course).toHaveProperty('category', null);
  });
});
