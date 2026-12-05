// test/e2e/course-delete-count-op198.e2e-spec.ts
//
// OP198 (batch 5 answers 2026-12-05): the delete warning counts every learner who still has the
// course in My Courses, each person once: an active, completed or expired enrolment. A cancelled
// enrolment is not counted (the course is already gone from that person's My Courses). The same
// number decides whether ?force=true is needed, and the Courses list sends it for the delete box.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Delete course: who loses it (OP198)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'del198';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@del198.test', password: 'Admin@12345', name: 'Asha Admin' };
  const PW = 'Known@12345';
  const people: string[] = [];

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  const code = (res: request.Response) => res.body.code ?? res.body.error?.code;
  const message = (res: request.Response) => res.body.message ?? res.body.error?.message;

  const makeCourse = async (title: string) =>
    (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body.id as string;
  const enrol = (userId: string, courseId: string, status: string) =>
    ds.query(`INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', $3)`, [userId, courseId, status]);
  const listCount = async (courseId: string) =>
    ((await admin.get('/api/v1/admin/courses?limit=100').expect(200)).body.items as { id: string; learners_with_course: number }[])
      .find((c) => c.id === courseId)!.learners_with_course;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Delete Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: ADMIN.name,
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    for (const n of ['a', 'b', 'c'])
      people.push((await admin.post('/api/v1/users', { email: `${n}@del198.test`, name: `Person ${n}`, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id);
  });

  afterAll(async () => {
    await app.close();
  });

  it('DC-01 counts each person once with an active, completed or expired enrolment, not a cancelled one', async () => {
    const courseId = await makeCourse('DC01 course');
    const [a, b, c] = people;
    await enrol(a, courseId, 'active');
    await enrol(b, courseId, 'cancelled');
    await enrol(c, courseId, 'expired');
    await enrol(c, courseId, 'completed'); // the same person twice counts once
    expect(await listCount(courseId)).toBe(2);
    const res = await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(409);
    expect(code(res)).toBe('course_has_enrolments');
    expect(message(res)).toBe('2 learners have this course in My Courses and will lose it.');
    expect(res.body.error?.details?.enrolment_count ?? res.body.details?.enrolment_count).toBe(2);
  });

  it('DC-02 only cancelled enrolments: nobody loses it, so no force is needed', async () => {
    const courseId = await makeCourse('DC02 course');
    await enrol(people[0], courseId, 'cancelled');
    expect(await listCount(courseId)).toBe(0);
    await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(204);
  });

  it('DC-03 one learner: the singular sentence', async () => {
    const courseId = await makeCourse('DC03 course');
    await enrol(people[0], courseId, 'completed');
    const res = await admin.delete(`/api/v1/admin/courses/${courseId}?confirm=delete`).expect(409);
    expect(message(res)).toBe('1 learner has this course in My Courses and will lose it.');
  });
});
