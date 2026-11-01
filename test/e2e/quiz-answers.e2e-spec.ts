// test/e2e/quiz-answers.e2e-spec.ts
//
// SEC39: the admin attempt route shows every correct answer, so it is for admins and
// the course's instructors only. Written as the attack: a learner calling it directly.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Correct answers stay hidden from learners (SEC39)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'quizanswers';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@quizanswers.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    as(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));

  let admin: ReturnType<typeof as>;
  let adminId: string;

  const person = async (tag: string, roles: string[]) => {
    const email = `${tag}@quizanswers.test`;
    const made = await admin.post('/api/v1/users', { email, name: tag, roles, password: PW, mustChangePassword: false }).expect(201);
    return { id: made.body.id as string, client: await signIn(email, PW) };
  };

  /** A published course with a one-question quiz, the given people enrolled. */
  const quizFor = async (userIds: string[], showCorrect: string, ownerId = adminId) => {
    courseNo += 1;
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ($1, $2, 'Short', $3, $3, 'published') RETURNING id`,
      [`Quiz course ${courseNo}`, `quiz-course-${courseNo}`, ownerId],
    );
    const [q] = await ds.query(
      `INSERT INTO "${SCHEMA}".quizzes (course_id, title, show_correct_answers, created_by) VALUES ($1, 'Quiz', $2, $3) RETURNING id`,
      [c.id, showCorrect, adminId],
    );
    const [qq] = await ds.query(
      `INSERT INTO "${SCHEMA}".quiz_questions (quiz_id, question_type, question_text) VALUES ($1, 'single_choice', 'Pick one') RETURNING id`,
      [q.id],
    );
    const [right] = await ds.query(
      `INSERT INTO "${SCHEMA}".quiz_question_options (question_id, option_text, is_correct, sort_order) VALUES ($1, 'Right', true, 0) RETURNING id`,
      [qq.id],
    );
    await ds.query(`INSERT INTO "${SCHEMA}".quiz_question_options (question_id, option_text, is_correct, sort_order) VALUES ($1, 'Wrong', false, 1)`, [qq.id]);
    for (const userId of userIds) {
      await ds.query(
        `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active')`,
        [userId, c.id],
      );
    }
    return { quizId: q.id as string, rightId: right.id as string };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Quiz Corp',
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

  it('Q-01 during a quiz a learner cannot read the answers from the admin route, and their own route has none', async () => {
    const l = await person('learnerone', ['learner']);
    const { quizId, rightId } = await quizFor([l.id], 'always');
    const started = await l.client.post(`/api/v1/learner/quizzes/${quizId}/attempts`).expect(201);
    const attemptId = started.body.attempt.id;

    const res = await l.client.get(`/api/v1/admin/attempts/${attemptId}`).expect(403);
    expect(JSON.stringify(res.body)).not.toContain(rightId);

    const own = await l.client.get(`/api/v1/learner/attempts/${attemptId}`).expect(200);
    expect(JSON.stringify(own.body)).not.toContain('correct_option_ids');
    expect(JSON.stringify(own.body)).not.toContain('is_correct');
  });

  it('Q-02 a finished attempt on a quiz set to never show answers: the admin route is refused and their own route hides them', async () => {
    const l = await person('learnertwo', ['learner']);
    const { quizId, rightId } = await quizFor([l.id], 'never');
    const started = await l.client.post(`/api/v1/learner/quizzes/${quizId}/attempts`).expect(201);
    const attemptId = started.body.attempt.id;
    await l.client.post(`/api/v1/learner/attempts/${attemptId}/submit`).expect(200);

    const res = await l.client.get(`/api/v1/admin/attempts/${attemptId}`).expect(403);
    expect(JSON.stringify(res.body)).not.toContain(rightId);

    const own = await l.client.get(`/api/v1/learner/attempts/${attemptId}`).expect(200);
    expect(JSON.stringify(own.body)).not.toContain(rightId);
  });

  it('Q-03 an instructor taking a quiz on someone else\'s course cannot read its answers', async () => {
    const i = await person('otherinstructor', ['instructor', 'learner']);
    const { quizId, rightId } = await quizFor([i.id], 'always');
    const started = await i.client.post(`/api/v1/learner/quizzes/${quizId}/attempts`).expect(201);

    const res = await i.client.get(`/api/v1/admin/attempts/${started.body.attempt.id}`).expect(403);
    expect(JSON.stringify(res.body)).not.toContain(rightId);
  });

  it('Q-04 the admin and the course\'s own instructor can still review an attempt with the answers', async () => {
    const owner = await person('ownerinstructor', ['instructor']);
    const l = await person('learnerfour', ['learner']);
    const { quizId, rightId } = await quizFor([l.id], 'never', owner.id);
    const started = await l.client.post(`/api/v1/learner/quizzes/${quizId}/attempts`).expect(201);
    const attemptId = started.body.attempt.id;
    await l.client.post(`/api/v1/learner/attempts/${attemptId}/submit`).expect(200);

    for (const reviewer of [admin, owner.client]) {
      const res = await reviewer.get(`/api/v1/admin/attempts/${attemptId}`).expect(200);
      expect(res.body.answers[0].correct_option_ids).toEqual([rightId]);
    }
  });
});
