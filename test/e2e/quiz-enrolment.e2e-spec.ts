// test/e2e/quiz-enrolment.e2e-spec.ts
//
// SEC41: starting a quiz never enrols anyone, so a cancellation stays cancelled. A quiz
// lesson also locks like any other lesson. Written as the attacks, plus normal use.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('A quiz never enrols anyone (SEC41)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'quizenrol';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@quizenrol.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let courseNo = 0;
  let learnerNo = 0;
  let adminId = '';

  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    as(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof as>;
  const code = (res: request.Response) => res.body.error?.code ?? res.body.code;

  const learner = async () => {
    learnerNo += 1;
    const email = `learner${learnerNo}@quizenrol.test`;
    const made = await admin.post('/api/v1/users', { email, name: `L${learnerNo}`, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201);
    return { id: made.body.id as string, client: await signIn(email, PW) };
  };

  /** A course whose only lesson is a one-question quiz. */
  const quizCourse = async () => {
    courseNo += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Quiz ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Quiz lesson', content_type: 'quiz' }).expect(201);
    const lessonId = lesson.body.id as string;
    const existing = await ds.query(`SELECT id FROM "${SCHEMA}".quizzes WHERE lesson_id = $1`, [lessonId]);
    const quizId: string = existing[0]?.id ?? (await ds.query(
      `INSERT INTO "${SCHEMA}".quizzes (course_id, lesson_id, title, created_by) VALUES ($1, $2, 'Quiz', $3) RETURNING id`,
      [course.body.id, lessonId, adminId],
    ))[0].id;
    const [q] = await ds.query(`INSERT INTO "${SCHEMA}".quiz_questions (quiz_id, question_type, question_text) VALUES ($1, 'single_choice', 'Pick') RETURNING id`, [quizId]);
    const [right] = await ds.query(`INSERT INTO "${SCHEMA}".quiz_question_options (question_id, option_text, is_correct) VALUES ($1, 'Right', true) RETURNING id`, [q.id]);
    return { courseId: course.body.id as string, lessonId, quizId, questionId: q.id as string, rightId: right.id as string };
  };
  const enrol = async (userId: string, courseId: string, status = 'active') =>
    (await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', $3) RETURNING id`,
      [userId, courseId, status],
    ))[0].id as string;
  const enrolments = (userId: string, courseId: string): Promise<Array<{ id: string; status: string }>> =>
    ds.query(`SELECT id, status FROM "${SCHEMA}".enrolments WHERE user_id = $1 AND course_id = $2`, [userId, courseId]);
  const attempts = (userId: string) => ds.query(`SELECT id FROM "${SCHEMA}".quiz_attempts WHERE user_id = $1`, [userId]);
  const progress = async (lessonId: string, enrolmentId: string) =>
    (await ds.query(`SELECT status FROM "${SCHEMA}".lesson_progress WHERE lesson_id = $1 AND enrolment_id = $2`, [lessonId, enrolmentId]))[0];

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Quiz Enrol Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    adminId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('E-01 someone never assigned the course cannot enrol themselves through a quiz ID', async () => {
    const l = await learner();
    const c = await quizCourse();
    const res = await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(403);
    expect(code(res)).toBe('enrolment_not_active');
    expect(await enrolments(l.id, c.courseId)).toEqual([]);
    expect(await attempts(l.id)).toEqual([]);
  });

  it.each(['cancelled', 'expired'])('E-02 a %s enrolment stays closed: no new enrolment, no attempt', async (status) => {
    const l = await learner();
    const c = await quizCourse();
    await enrol(l.id, c.courseId, status);
    expect(code(await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(403))).toBe('enrolment_not_active');
    expect((await enrolments(l.id, c.courseId)).map((e) => e.status)).toEqual([status]);
    expect(await attempts(l.id)).toEqual([]);
  });

  it('E-03 cancelled during an open attempt: answers and submit are refused, the lesson is not completed', async () => {
    const l = await learner();
    const c = await quizCourse();
    const enrolmentId = await enrol(l.id, c.courseId);
    const attemptId = (await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(201)).body.attempt.id;
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'cancelled' WHERE id = $1`, [enrolmentId]);

    const answers = { answers: [{ question_id: c.questionId, selected_option_ids: [c.rightId] }] };
    expect(code(await l.client.patch(`/api/v1/learner/attempts/${attemptId}/answers`, answers).expect(403))).toBe('enrolment_not_active');
    expect(code(await l.client.post(`/api/v1/learner/attempts/${attemptId}/submit`).expect(403))).toBe('enrolment_not_active');
    expect((await progress(c.lessonId, enrolmentId))?.status).not.toBe('completed');
    expect((await enrolments(l.id, c.courseId)).map((e) => e.status)).toEqual(['cancelled']);
  });

  it('E-04 an assigned learner takes and passes the quiz as before', async () => {
    const l = await learner();
    const c = await quizCourse();
    const enrolmentId = await enrol(l.id, c.courseId);
    const attemptId = (await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(201)).body.attempt.id;
    await l.client.patch(`/api/v1/learner/attempts/${attemptId}/answers`, { answers: [{ question_id: c.questionId, selected_option_ids: [c.rightId] }] }).expect(204);
    await l.client.post(`/api/v1/learner/attempts/${attemptId}/submit`).expect(200);
    expect((await progress(c.lessonId, enrolmentId)).status).toBe('completed');
  });

  it('E-05 retaking a quiz on a finished course uses that enrolment, with no second one', async () => {
    const l = await learner();
    const c = await quizCourse();
    const enrolmentId = await enrol(l.id, c.courseId, 'completed');
    await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(201);
    expect(await enrolments(l.id, c.courseId)).toEqual([{ id: enrolmentId, status: 'completed' }]);
  });

  it('E-06 a locked quiz lesson cannot be started, and can be once it unlocks', async () => {
    const l = await learner();
    const c = await quizCourse();
    await enrol(l.id, c.courseId);
    // Unlock days count only in a scheduled course at lesson level (LF4, DEC-105).
    await ds.query(
      `UPDATE "${SCHEMA}".courses SET drip_mode = 'scheduled', schedule_granularity = 'lesson', schedule_date_mode = 'relative_enrolment' WHERE id = $1`,
      [c.courseId],
    );
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_offset_days = 30 WHERE id = $1`, [c.lessonId]);
    expect(code(await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(409))).toBe('lesson_locked');
    expect(await attempts(l.id)).toEqual([]);
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_offset_days = NULL WHERE id = $1`, [c.lessonId]);
    await l.client.post(`/api/v1/learner/quizzes/${c.quizId}/attempts`).expect(201);
  });
});
