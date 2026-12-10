// test/e2e/learner-fields-op225-op231.e2e-spec.ts
//
// Learner screen items batch (user 2026-12-10):
// - OP225: the course page answer carries the enrolment's completed_at, so a completed course can
//   say "Completed on time" or "Completed late" instead of counting down its due date.
// - OP231: Home's "Due and overdue" rows carry started_at, so a course the learner has opened but
//   not yet finished a lesson in reads "Started", not "Not started".
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Learner fields for the course page and Home (OP225, OP231)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'lf225';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@lf225.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;

  const q = (sql: string, params: unknown[] = []) => ds.query(sql.replace(/\bT\./g, `"${SCHEMA}".`), params);
  const makeCourse = async (title: string) => {
    const courseId = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body.id as string;
    const modId = (await admin.post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body.id as string;
    const lessonId = (await admin.post(`/api/v1/admin/modules/${modId}/lessons`, { title: 'L', content_type: 'text' }).expect(201)).body.id as string;
    await q(`UPDATE T.courses SET status = 'published', published_at = now() WHERE id = $1`, [courseId]);
    return { courseId, lessonId };
  };
  const learnerOn = async (email: string, courseId: string) => {
    const userId = (await admin.post('/api/v1/users', { email, name: email.split('@')[0], roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    const [{ id }] = await q(`INSERT INTO T.enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`, [userId, courseId]);
    return { enrolmentId: id as string, c: await signIn(email, PW) };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'LF 225 Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('OP225-A the course page answer has completed_at: the date for a completed enrolment, null for an active one', async () => {
    const { courseId } = await makeCourse('OP225 course');
    const done = await learnerOn('op225.done@lf225.test', courseId);
    const busy = await learnerOn('op225.busy@lf225.test', courseId);
    await q(`UPDATE T.enrolments SET status = 'completed', completed_at = '2026-12-01T10:00:00Z' WHERE id = $1`, [done.enrolmentId]);

    const d = (await done.c.get(`/api/v1/learner/courses/${done.enrolmentId}`).expect(200)).body.enrolment;
    expect(d.completed_at).toBe('2026-12-01T10:00:00.000Z');
    const b = (await busy.c.get(`/api/v1/learner/courses/${busy.enrolmentId}`).expect(200)).body.enrolment;
    expect(b).toHaveProperty('completed_at', null);
  });

  it('OP231-A Home due rows have started_at: null before the learner opens a lesson, set after', async () => {
    const { courseId, lessonId } = await makeCourse('OP231 course');
    const l = await learnerOn('op231@lf225.test', courseId);
    await q(`UPDATE T.enrolments SET due_date = now() + interval '5 days' WHERE id = $1`, [l.enrolmentId]);
    const row = async () =>
      ((await l.c.get('/api/v1/learner/home').expect(200)).body.due_soon as Array<{ enrolment_id: string; started_at: string | null }>)
        .find((r) => r.enrolment_id === l.enrolmentId)!;

    expect(await row()).toHaveProperty('started_at', null);
    await l.c.get(`/api/v1/learner/courses/${l.enrolmentId}/lessons/${lessonId}`).expect(200);
    const after = await row();
    expect(after.started_at).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(after.started_at!))).toBe(false);
  });
});
