// test/e2e/learner-home-deleted-lessons-op183.e2e-spec.ts
//
// OP183 (batch 8, user 2026-12-06 a): a deleted lesson no longer counts for percent and drip, so
// learner Home leaves it out too: time spent, lessons finished per week, the quiz average and the
// last quiz results. A lesson with learner progress is deleted only when the workspace allows it
// (allow_lesson_delete_with_progress) and the admin confirms (force); a module with learner
// progress cannot be deleted at all, so a deleted lesson is the only real case.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Learner home leaves out deleted lessons (OP183)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'homedeleted';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@homedeleted.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let courseNo = 0;
  let adminId = '';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;

  const newLearner = async (name: string) => {
    const email = `${name}@homedeleted.test`;
    const id = (await admin.post('/api/v1/users', { email, name, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    return { id, api: await signIn(email, PW) };
  };

  /** An active course for this user with two lessons: `kept`, and `deleted` (deleted later by remove()). */
  const course = async (userId: string) => {
    courseNo += 1;
    const c = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Deleted ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${c.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = async (title: string) =>
      (await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title, content_type: 'text' }).expect(201)).body.id as string;
    const ids = { kept: await lesson('Kept'), deleted: await lesson('Gone') };
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [userId, c.body.id],
    );
    // force=true: learners have progress on it (the admin's delete box sends the same).
    const remove = () => admin.delete(`/api/v1/admin/lessons/${ids.deleted}?force=true`).expect(204);
    return { courseId: c.body.id as string, enrolmentId: e.id as string, ids, remove };
  };

  const progress = (userId: string, c: { enrolmentId: string; courseId: string }, lessonId: string, cols: { seconds?: number; completedAt?: string; best?: number }) =>
    ds.query(
      `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, time_spent_seconds, completed_at, best_score_percent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [c.enrolmentId, lessonId, userId, c.courseId, cols.completedAt ? 'completed' : 'in_progress', cols.seconds ?? 0, cols.completedAt ?? null, cols.best ?? null],
    );

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Home Deleted Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    [{ id: adminId }] = await ds.query(`SELECT id FROM "${SCHEMA}".users WHERE name = 'Admin'`);
    // The workspace setting that lets an admin delete a lesson learners have progress on.
    await ds.query(`UPDATE "${SCHEMA}".tenant_settings SET allow_lesson_delete_with_progress = true`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('HD-01 time spent leaves out a deleted lesson', async () => {
    const me = await newLearner('time');
    const c = await course(me.id);
    await progress(me.id, c, c.ids.kept, { seconds: 300 });
    await progress(me.id, c, c.ids.deleted, { seconds: 4000 });
    await c.remove();

    const home = (await me.api.get('/api/v1/learner/home').expect(200)).body;
    expect(home.time_spent_seconds).toBe(300);
  });

  it('HD-02 lessons finished per week leave out a deleted lesson', async () => {
    const me = await newLearner('weeks');
    const c = await course(me.id);
    const now = new Date().toISOString();
    await progress(me.id, c, c.ids.kept, { completedAt: now });
    await progress(me.id, c, c.ids.deleted, { completedAt: now });
    await c.remove();

    const weeks = (await me.api.get('/api/v1/learner/home').expect(200)).body.weekly_lessons as { lessons: number }[];
    expect(weeks[7].lessons).toBe(1);
    expect(weeks.reduce((a, w) => a + w.lessons, 0)).toBe(1);
  });

  /** A quiz on this lesson with one submitted attempt at this score, `minsAgo` minutes ago. */
  const quizAttempt = async (userId: string, c: { enrolmentId: string; courseId: string }, lessonId: string, score: number, minsAgo: number) => {
    const [q] = await ds.query(
      `INSERT INTO "${SCHEMA}".quizzes (course_id, lesson_id, title, created_by) VALUES ($1, $2, 'Q', $3) RETURNING id`,
      [c.courseId, lessonId, adminId],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".quiz_attempts (quiz_id, user_id, enrolment_id, attempt_number, total_questions, total_points, pass_mark_percent,
         score_percent, passed, status, submitted_at)
       VALUES ($1, $2, $3, 1, 5, 5, 70, $4, $5, 'submitted', $6)`,
      [q.id, userId, c.enrolmentId, score, score >= 70, new Date(Date.now() - minsAgo * 60_000).toISOString()],
    );
  };

  it('HD-03 the quiz average leaves out a quiz in a deleted lesson', async () => {
    const me = await newLearner('average');
    const c = await course(me.id);
    await progress(me.id, c, c.ids.kept, { completedAt: new Date().toISOString(), best: 80 });
    await progress(me.id, c, c.ids.deleted, { completedAt: new Date().toISOString(), best: 20 });
    await c.remove();

    const qr = (await me.api.get('/api/v1/learner/home').expect(200)).body.quiz_results;
    expect(qr.average_best_percent).toBe(80);
    expect(qr.quizzes_taken).toBe(1);
  });

  it('HD-04 the last quiz results leave out attempts on a deleted lesson', async () => {
    const me = await newLearner('recent');
    const c = await course(me.id);
    await quizAttempt(me.id, c, c.ids.kept, 90, 30);
    await quizAttempt(me.id, c, c.ids.deleted, 40, 20);
    await c.remove();

    const recent = (await me.api.get('/api/v1/learner/home').expect(200)).body.quiz_results.recent as { lesson_id: string; score_percent: number }[];
    expect(recent.map((r) => r.lesson_id)).toEqual([c.ids.kept]);
    expect(recent[0].score_percent).toBe(90);
  });
});
