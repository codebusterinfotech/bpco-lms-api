// test/e2e/quiz-settings.e2e-spec.ts
//
// LF10: "Randomise question/option order" shuffles per attempt, and a resumed attempt keeps
// its order. LF11: partial credit on a multiple-answer question: each right tick earns its share,
// each wrong tick takes one share away, never below 0 (user 2026-11-05, option a).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Quiz settings do what they say (LF10, LF11, LF13)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'quizsettings';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@quizsettings.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let n = 0;
  let adminId = '';

  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    as(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof as>;

  /** A learner enrolled in a course whose only lesson is a quiz with the given questions. */
  const quizFor = async (
    settings: { randomise_question_order?: boolean; randomise_option_order?: boolean },
    questions: { type: string; points: number; partial?: boolean; options: boolean[] }[],
  ) => {
    n += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Quiz ${n}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Quiz', content_type: 'quiz' }).expect(201);
    const existing = await ds.query(`SELECT id FROM "${SCHEMA}".quizzes WHERE lesson_id = $1`, [lesson.body.id]);
    const quizId: string = existing[0]?.id ?? (await ds.query(
      `INSERT INTO "${SCHEMA}".quizzes (course_id, lesson_id, title, created_by) VALUES ($1, $2, 'Quiz', $3) RETURNING id`,
      [course.body.id, lesson.body.id, adminId],
    ))[0].id;
    await ds.query(
      `UPDATE "${SCHEMA}".quizzes SET randomise_question_order = $2, randomise_option_order = $3, pass_mark_percent = 1 WHERE id = $1`,
      [quizId, !!settings.randomise_question_order, !!settings.randomise_option_order],
    );
    const made: { id: string; options: { id: string; correct: boolean }[] }[] = [];
    for (const [qi, q] of questions.entries()) {
      const [row] = await ds.query(
        `INSERT INTO "${SCHEMA}".quiz_questions (quiz_id, question_type, question_text, points, partial_credit_enabled, sort_order) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [quizId, q.type, `Q${qi + 1}`, q.points, !!q.partial, qi],
      );
      const options = [];
      for (const [oi, correct] of q.options.entries()) {
        const [o] = await ds.query(
          `INSERT INTO "${SCHEMA}".quiz_question_options (question_id, option_text, is_correct, sort_order) VALUES ($1, $2, $3, $4) RETURNING id`,
          [row.id, `Q${qi + 1} option ${oi + 1}`, correct, oi],
        );
        options.push({ id: o.id as string, correct });
      }
      made.push({ id: row.id as string, options });
    }
    const email = `learner${n}@quizsettings.test`;
    const user = await admin.post('/api/v1/users', { email, name: `L${n}`, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201);
    const [enrolment] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [user.body.id, course.body.id],
    );
    return { quizId, questions: made, learner: await signIn(email, PW), lessonId: lesson.body.id as string, enrolmentId: enrolment.id as string };
  };
  const eight = Array.from({ length: 8 }, () => ({ type: 'single_choice', points: 1, options: [true, false, false, false, false, false] }));

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Quiz Settings Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('Q-01 randomise off: questions and options come in the set order', async () => {
    const z = await quizFor({}, eight);
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    expect(start.questions.map((q: { id: string }) => q.id)).toEqual(z.questions.map((q) => q.id));
    expect(start.questions[0].options.map((o: { id: string }) => o.id)).toEqual(z.questions[0].options.map((o) => o.id));
  });

  it('Q-02 randomise on: the order is shuffled, and resuming the attempt shows the same order', async () => {
    const z = await quizFor({ randomise_question_order: true, randomise_option_order: true }, eight);
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    const order = start.questions.map((q: { id: string }) => q.id);
    const optionOrders = start.questions.map((q: { options: { id: string }[] }) => q.options.map((o) => o.id).join());
    expect(order).not.toEqual(z.questions.map((q) => q.id)); // 1 in 40,320 to fail by chance
    expect([...order].sort()).toEqual(z.questions.map((q) => q.id).sort());
    const setOptionOrders = z.questions.map((q) => q.options.map((o) => o.id).join());
    expect(optionOrders.some((o: string, i: number) => o !== setOptionOrders[i])).toBe(true);
    const resumed = (await z.learner.get(`/api/v1/learner/attempts/${start.attempt.id}`).expect(200)).body;
    expect(resumed.questions.map((q: { id: string }) => q.id)).toEqual(order);
    expect(resumed.questions.map((q: { options: { id: string }[] }) => q.options.map((o) => o.id).join())).toEqual(optionOrders);
  });

  it('Q-03 partial credit: right ticks earn their share, wrong ticks take one away, never below 0; off stays all-or-nothing', async () => {
    const multi = (partial: boolean) => ({ type: 'multiple_choice', points: 3, partial, options: [true, true, true, false, false] });
    const z = await quizFor({}, [multi(true), multi(true), multi(true), multi(false)]);
    const [a, b, c, d] = z.questions;
    const right = (q: typeof a) => q.options.filter((o) => o.correct).map((o) => o.id);
    const wrong = (q: typeof a) => q.options.filter((o) => !o.correct).map((o) => o.id);
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    await z.learner.patch(`/api/v1/learner/attempts/${start.attempt.id}/answers`, {
      answers: [
        { question_id: a.id, selected_option_ids: [...right(a).slice(0, 2), wrong(a)[0]] }, // 2 right, 1 wrong: 1 point
        { question_id: b.id, selected_option_ids: [...right(b), ...wrong(b)] }, // all ticked: 3 - 2 = 1 point
        { question_id: c.id, selected_option_ids: [right(c)[0], ...wrong(c)] }, // 1 right, 2 wrong: 0, not negative
        { question_id: d.id, selected_option_ids: right(d).slice(0, 2) }, // partial off, 2 of 3: 0
      ],
    }).expect((r) => { if (r.status >= 300) throw new Error(`answers: ${r.status} ${JSON.stringify(r.body)}`); });
    await z.learner.post(`/api/v1/learner/attempts/${start.attempt.id}/submit`).expect((r) => { if (r.status >= 300) throw new Error(`submit: ${r.status}`); });
    const points = await ds.query(
      `SELECT question_id, points_earned::float AS p FROM "${SCHEMA}".quiz_attempt_answers WHERE attempt_id = $1`,
      [start.attempt.id],
    );
    const by = new Map(points.map((r: { question_id: string; p: number }) => [r.question_id, r.p]));
    expect([by.get(a.id), by.get(b.id), by.get(c.id), by.get(d.id)]).toEqual([1, 1, 0, 0]);
    const [att] = await ds.query(`SELECT earned_points::float AS e FROM "${SCHEMA}".quiz_attempts WHERE id = $1`, [start.attempt.id]);
    expect(att.e).toBe(2);
  });

  it('Q-04 the result lists the options of each question in words; correct answers and explanations only when the quiz allows', async () => {
    const one = [{ type: 'single_choice', points: 1, options: [true, false] }];
    const check = async (show: string, explain: boolean) => {
      const z = await quizFor({}, one);
      await ds.query(`UPDATE "${SCHEMA}".quizzes SET show_correct_answers = $2, show_explanations = $3 WHERE id = $1`, [z.quizId, show, explain]);
      await ds.query(`UPDATE "${SCHEMA}".quiz_questions SET explanation = 'Because.' WHERE id = $1`, [z.questions[0].id]);
      const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
      const wrong = z.questions[0].options.find((o) => !o.correct)!.id;
      await z.learner.patch(`/api/v1/learner/attempts/${start.attempt.id}/answers`, { answers: [{ question_id: z.questions[0].id, selected_option_ids: [wrong] }] });
      await z.learner.post(`/api/v1/learner/attempts/${start.attempt.id}/submit`);
      const res = (await z.learner.get(`/api/v1/learner/attempts/${start.attempt.id}`).expect(200)).body;
      return res.results[0];
    };
    const open = await check('always', true);
    expect(open.options.map((o: { option_text: string }) => o.option_text)).toEqual(['Q1 option 1', 'Q1 option 2']);
    expect(open.options[0].is_correct).toBeUndefined(); // the option list never says which is right
    expect(open.correct_option_ids).toHaveLength(1);
    expect(open.explanation).toBe('Because.');
    const hidden = await check('never', false);
    expect(hidden.options.map((o: { option_text: string }) => o.option_text)).toEqual(['Q1 option 2']); // only what they picked (SEC39)
    expect(hidden.correct_option_ids).toBeUndefined();
    expect(hidden.explanation).toBeUndefined();
  });

  it('Q-05 SEC67 starts sent at the same moment on a one-attempt quiz make only one attempt', async () => {
    const { quizId, learner } = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    await ds.query(`UPDATE "${SCHEMA}".quizzes SET max_attempts = 1 WHERE id = $1`, [quizId]);
    const results = await Promise.all(Array.from({ length: 5 }, () => learner.post(`/api/v1/learner/quizzes/${quizId}/attempts`)));
    const made = results.filter((r) => r.status === 201 || r.status === 200);
    expect(made).toHaveLength(1);
    for (const r of results.filter((x) => !made.includes(x))) expect(r.body.code ?? r.body.error?.code).toBe('already_in_progress');
    const [{ n: rows }] = await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".quiz_attempts WHERE quiz_id = $1`, [quizId]);
    expect(rows).toBe(1);
  });

  it('Q-06 LF86 a re-enrolled learner gets a fresh quiz history: attempts and cooldown of the old enrolment do not count', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    await ds.query(`UPDATE "${SCHEMA}".quizzes SET max_attempts = 1, cooldown_hours = 24, pass_mark_percent = 100 WHERE id = $1`, [z.quizId]);
    const wrong = z.questions[0].options.find((o) => !o.correct)!.id;
    const failOnce = async () => {
      const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
      await z.learner.patch(`/api/v1/learner/attempts/${start.attempt.id}/answers`, { answers: [{ question_id: z.questions[0].id, selected_option_ids: [wrong] }] });
      const res = (await z.learner.post(`/api/v1/learner/attempts/${start.attempt.id}/submit`).expect((r) => { if (r.status >= 300) throw new Error(`submit: ${r.status}`); })).body;
      return { attemptId: start.attempt.id as string, result: res };
    };
    const quizCard = async (enrolmentId: string) =>
      (await z.learner.get(`/api/v1/learner/courses/${enrolmentId}/lessons/${z.lessonId}`).expect(200)).body.content.quiz;

    // Old enrolment: the one attempt is used and failed, so no more starts.
    const first = await failOnce();
    expect(first.result.retry_info.can_retry).toBe(false);
    const blocked = await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(409);
    expect(blocked.body.code ?? blocked.body.error?.code).toBe('max_attempts_exceeded');
    expect((await quizCard(z.enrolmentId)).attempts_used).toBe(1);

    // Admin cancels and re-enrols: a new enrolment with a fresh quiz history.
    await admin.post(`/api/v1/admin/enrolments/${z.enrolmentId}/cancel`, { reason: 'LF86 check' }).expect((r) => { if (r.status >= 300) throw new Error(`cancel: ${r.status} ${JSON.stringify(r.body)}`); });
    const re = await admin.post(`/api/v1/admin/enrolments/${z.enrolmentId}/re-enrol`, {}).expect((r) => { if (r.status >= 300) throw new Error(`re-enrol: ${r.status} ${JSON.stringify(r.body)}`); });
    const newId: string = re.body.new_enrolment?.id;
    expect(newId).toBeTruthy();
    expect(newId).not.toBe(z.enrolmentId);
    expect((await quizCard(newId)).attempts_used).toBe(0);
    expect((await z.learner.get(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(200)).body.data).toHaveLength(0);

    // The new enrolment gets its own one attempt (the old cooldown does not apply) and it lands on the new enrolment.
    const second = await failOnce();
    const [row] = await ds.query(`SELECT enrolment_id, attempt_number FROM "${SCHEMA}".quiz_attempts WHERE id = $1`, [second.attemptId]);
    expect(row).toEqual({ enrolment_id: newId, attempt_number: 1 });
    // Its own limit still holds: no third start on the new enrolment.
    const again = await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(409);
    expect(again.body.code ?? again.body.error?.code).toBe('max_attempts_exceeded');
    expect((await quizCard(newId)).attempts_used).toBe(1);
    // The old enrolment's history is kept for the admin.
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".quiz_attempts WHERE quiz_id = $1`, [z.quizId]);
    expect(n).toBe(2);
  });

  it('Q-07 OP152 a partial-credit part score (1.5 points) submits and is kept with its decimals', async () => {
    const z = await quizFor({}, [{ type: 'multiple_choice', points: 3, partial: true, options: [true, true, false, false] }]);
    const [q] = z.questions;
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    await z.learner.patch(`/api/v1/learner/attempts/${start.attempt.id}/answers`, {
      answers: [{ question_id: q.id, selected_option_ids: [q.options.find((o) => o.correct)!.id] }], // 1 of 2 right: 1.5 points
    }).expect((r) => { if (r.status >= 300) throw new Error(`answers: ${r.status}`); });
    const res = await z.learner.post(`/api/v1/learner/attempts/${start.attempt.id}/submit`)
      .expect((r) => { if (r.status >= 300) throw new Error(`submit: ${r.status} ${JSON.stringify(r.body)}`); });
    expect(res.body.attempt.earned_points).toBe(1.5);
    expect(res.body.attempt.score_percent).toBe(50);
    const [att] = await ds.query(`SELECT earned_points::float AS e, status FROM "${SCHEMA}".quiz_attempts WHERE id = $1`, [start.attempt.id]);
    expect(att).toEqual({ e: 1.5, status: 'submitted' });
    // Reading the attempt again gives the same part score.
    const again = (await z.learner.get(`/api/v1/learner/attempts/${start.attempt.id}`).expect(200)).body;
    expect(again.attempt.earned_points).toBe(1.5);
    // The admin's attempt list and attempt detail show it as a number too.
    const list = (await admin.get(`/api/v1/admin/quizzes/${z.quizId}/attempts`).expect(200)).body;
    expect(list.data.find((a: { id: string }) => a.id === start.attempt.id).earned_points).toBe(1.5);
    const detail = (await admin.get(`/api/v1/admin/attempts/${start.attempt.id}`).expect(200)).body;
    expect(detail.attempt.earned_points).toBe(1.5);
  });
});
