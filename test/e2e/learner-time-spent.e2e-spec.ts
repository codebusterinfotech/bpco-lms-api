// test/e2e/learner-time-spent.e2e-spec.ts
//
// LF21: the learner home sends the real tracked lesson time (same source as the admin's
// "Time spent" on an enrolment), so My Courses can show "Time spent" instead of a sum of
// course length estimates. Cancelled courses and other learners' time never count.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Learner home: real time spent (LF21)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'timespent';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@timespent.test', password: 'Admin@12345' };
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

  const newLearner = async (name: string) => {
    const email = `${name}@timespent.test`;
    const id = (await admin.post('/api/v1/users', { email, name, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    return { id, api: await signIn(email, PW) };
  };

  /** A one-lesson course; the user enrolled with this status and this many tracked seconds on the lesson. */
  const courseWithTime = async (userId: string, status: 'active' | 'completed' | 'cancelled', seconds: number) => {
    courseNo += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Time ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'L', content_type: 'text' }).expect(201);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', $3) RETURNING id`,
      [userId, course.body.id, status],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, time_spent_seconds)
       VALUES ($1, $2, $3, $4, 'in_progress', $5)`,
      [e.id, lesson.body.id, userId, course.body.id, seconds],
    );
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Time Corp',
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

  it('T-01 a learner with no lesson time gets 0', async () => {
    const l = await newLearner('fresh');
    const home = await l.api.get('/api/v1/learner/home').expect(200);
    expect(home.body.time_spent_seconds).toBe(0);
  });

  it('T-02 home sums the learner\'s own tracked lesson time; cancelled courses and other learners do not count', async () => {
    const me = await newLearner('me');
    const other = await newLearner('other');
    await courseWithTime(me.id, 'active', 1200);
    await courseWithTime(me.id, 'completed', 600);
    await courseWithTime(me.id, 'cancelled', 5000);
    await courseWithTime(other.id, 'active', 9999);

    const home = await me.api.get('/api/v1/learner/home').expect(200);
    expect(home.body.time_spent_seconds).toBe(1800);
  });
});
