// test/e2e/learner-lesson-counts.e2e-spec.ts
//
// LF59 (user 2026-11-09, a): every learner progress "X of Y" counts required lessons, like the
// percent and the completion rule. Home's "Continue learning" card gets the real counts from the
// API (it used to work them out as percent x all lessons), and the completion summary counts only
// required lessons as done (an optional lesson made it read "5 of 4").
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Learner lesson counts use required lessons (LF59)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'lessoncounts';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@lessoncounts.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let enrolmentId = '';
  const ids: string[] = [];

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let learner: ReturnType<typeof client>;
  const complete = async (lessonId: string) => {
    const base = `/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}`;
    await learner.get(base).expect(200);
    await learner.patch(`${base}/position`, { scrolled_to_bottom: true }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_progress SET first_accessed_at = now() - interval '1 hour' WHERE lesson_id = $1`, [lessonId]); // OP182: real time to read it
    await learner.post(`${base}/complete`, {}).expect(200);
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Lesson Counts Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const admin = await signIn(ADMIN.email, ADMIN.password);
    const learnerId = (await admin.post('/api/v1/users', { email: 'learner@lessoncounts.test', name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn('learner@lessoncounts.test', PW);

    // 3 required lessons and 1 optional one.
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Counts course', short_description: 'x' }).expect(201)).body;
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    for (const t of ['R1', 'R2', 'R3', 'Optional']) {
      ids.push((await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: t, content_type: 'text' }).expect(201)).body.id);
    }
    await admin.patch(`/api/v1/admin/lessons/${ids[3]}`, { is_required: false }).expect(200);
    [{ id: enrolmentId }] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.id],
    );
    await complete(ids[0]);
    await complete(ids[3]); // the optional one
  });

  afterAll(async () => {
    await app.close();
  });

  it('LC-01 Home "Continue learning" sends the completed and required counts', async () => {
    const home = (await learner.get('/api/v1/learner/home').expect(200)).body;
    const card = home.continue_learning.find((c: { enrolment_id: string }) => c.enrolment_id === enrolmentId);
    expect(card).toMatchObject({ lessons_completed_count: 1, total_required_lessons: 3 });
    expect(card.course.lesson_count).toBe(4); // the course size still counts every lesson
  });

  it('LC-02 the completion summary counts only required lessons as done (optional one done too)', async () => {
    await complete(ids[1]);
    await complete(ids[2]); // all 3 required done: the course is completed
    const s = (await learner.get(`/api/v1/learner/enrolments/${enrolmentId}/completion-summary`).expect(200)).body;
    expect(s.stats).toMatchObject({ lessons_completed: 3, total_lessons: 3 });
  });
});
