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
    del: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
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
    // OP160 step 6 (user 5a): an explanation gives the answer away, so it shows only with the correct answers.
    const neverButExplain = await check('never', true);
    expect(neverButExplain.explanation).toBeUndefined();
    const failedOnlyAfterPass = await check('only_after_pass', true); // this attempt failed
    expect(failedOnlyAfterPass.explanation).toBeUndefined();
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

  // ---- OP153 / OP160 step 4 (user 6a): questions learners already answered ----
  const takeQuiz = async (z: Awaited<ReturnType<typeof quizFor>>, picks: Record<string, string[]>) => {
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    await z.learner.patch(`/api/v1/learner/attempts/${start.attempt.id}/answers`, {
      answers: Object.entries(picks).map(([question_id, selected_option_ids]) => ({ question_id, selected_option_ids })),
    }).expect((r) => { if (r.status >= 300) throw new Error(`answers: ${r.status}`); });
    await z.learner.post(`/api/v1/learner/attempts/${start.attempt.id}/submit`).expect((r) => { if (r.status >= 300) throw new Error(`submit: ${r.status}`); });
    return start.attempt.id as string;
  };
  const adminQuestion = async (lessonId: string, questionId: string) =>
    (await admin.get(`/api/v1/admin/lessons/${lessonId}/quiz`).expect(200)).body.questions
      .find((q: { id: string }) => q.id === questionId);

  it('Q-08 OP153 saving an answered question keeps its answer choices, so the learner\'s review still shows what they picked', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    const attemptId = await takeQuiz(z, { [q.id]: [q.options[0].id] });
    const before = await adminQuestion(z.lessonId, q.id);
    // The admin app sends the option ids it has; an older client sends only the texts.
    const withIds = { question_type: 'single_choice', question_text: 'Q1 reworded', points: 1, options: before.options.map((o: { id: string; option_text: string; is_correct: boolean }) => ({ id: o.id, option_text: o.option_text, is_correct: o.is_correct })) };
    await admin.patch(`/api/v1/admin/quizzes/${z.quizId}/questions/${q.id}`, withIds).expect(200);
    const textsOnly = { ...withIds, options: withIds.options.map(({ option_text, is_correct }: { option_text: string; is_correct: boolean }) => ({ option_text, is_correct })) };
    await admin.patch(`/api/v1/admin/quizzes/${z.quizId}/questions/${q.id}`, textsOnly).expect(200);
    const after = await adminQuestion(z.lessonId, q.id);
    expect(after.options.map((o: { id: string }) => o.id)).toEqual(before.options.map((o: { id: string }) => o.id));
    const review = (await z.learner.get(`/api/v1/learner/attempts/${attemptId}`).expect(200)).body;
    expect(review.results[0].options.map((o: { option_text: string }) => o.option_text)).toContain('Q1 option 1');
  });

  it('Q-09 OP153 an option learners picked cannot be removed; the question stays as it was', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false, false] }]);
    const [q] = z.questions;
    await takeQuiz(z, { [q.id]: [q.options[2].id] });
    const before = await adminQuestion(z.lessonId, q.id);
    const res = await admin.patch(`/api/v1/admin/quizzes/${z.quizId}/questions/${q.id}`, {
      question_type: 'single_choice', question_text: 'Q1', points: 1,
      options: before.options.slice(0, 2).map((o: { id: string; option_text: string; is_correct: boolean }) => ({ id: o.id, option_text: o.option_text, is_correct: o.is_correct })),
    }).expect(409);
    expect(res.body.code ?? res.body.error?.code).toBe('option_picked');
    expect((await adminQuestion(z.lessonId, q.id)).options).toHaveLength(3);
  });

  it('Q-10 OP153 an answered question cannot be deleted (plain message); an unanswered one can', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }, { type: 'single_choice', points: 1, options: [true, false] }]);
    const [answered, fresh] = z.questions;
    await takeQuiz(z, { [answered.id]: [answered.options[0].id] });
    // A submit stores a (possibly empty) answer row for every question, so both count as answered.
    // A question no learner has met yet deletes normally.
    const z2 = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const res = await admin.del(`/api/v1/admin/quizzes/${z.quizId}/questions/${answered.id}`).expect(409);
    expect(res.body.code ?? res.body.error?.code).toBe('question_answered');
    expect(res.body.message ?? res.body.error?.message).toContain('already answered');
    expect((await admin.del(`/api/v1/admin/quizzes/${z.quizId}/questions/${fresh.id}`).expect(409)).body.code).toBe('question_answered');
    await admin.del(`/api/v1/admin/quizzes/${z2.quizId}/questions/${z2.questions[0].id}`).expect(200);
  });

  it('Q-12 OP160 "Allow retakes after passing": off by default, a passed quiz cannot be started again; on, it can', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    const admQuiz = (await admin.get(`/api/v1/admin/lessons/${z.lessonId}/quiz`).expect(200)).body;
    expect(admQuiz.allow_retake_after_pass).toBe(false);
    const passedId = await takeQuiz(z, { [q.id]: [q.options[0].id] });
    // The result says why there is no retake, and the lesson says the setting.
    const result = (await z.learner.post(`/api/v1/learner/attempts/${passedId}/submit`).expect((r) => { if (r.status >= 300) throw new Error(`${r.status}`); })).body;
    expect(result.retry_info).toMatchObject({ can_retry: false, reason: 'passed' });
    const lesson = (await z.learner.get(`/api/v1/learner/courses/${z.enrolmentId}/lessons/${z.lessonId}`).expect(200)).body;
    expect(lesson.content.quiz.allow_retake_after_pass).toBe(false);
    const refused = await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(409);
    expect(refused.body.code ?? refused.body.error?.code).toBe('already_passed');
    // Switched on: a retake is offered and can start.
    const on = (await admin.patch(`/api/v1/admin/quizzes/${z.quizId}`, { allow_retake_after_pass: true }).expect(200)).body;
    expect(on.allow_retake_after_pass).toBe(true);
    const again = (await z.learner.post(`/api/v1/learner/attempts/${passedId}/submit`).expect((r) => { if (r.status >= 300) throw new Error(`${r.status}`); })).body;
    expect(again.retry_info).toMatchObject({ can_retry: true, reason: 'eligible' });
    await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201);
  });

  it('Q-13 OP160 during a cooldown the lesson says when the learner can try again', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    await admin.patch(`/api/v1/admin/quizzes/${z.quizId}`, { cooldown_hours: 2, pass_mark_percent: 100 }).expect(200);
    const lessonQuiz = async () => (await z.learner.get(`/api/v1/learner/courses/${z.enrolmentId}/lessons/${z.lessonId}`).expect(200)).body.content.quiz;
    expect((await lessonQuiz()).retry_at).toBeNull();
    await takeQuiz(z, { [q.id]: [q.options[1].id] }); // wrong: failed
    const [{ s }] = await ds.query(`SELECT submitted_at AS s FROM "${SCHEMA}".quiz_attempts WHERE quiz_id = $1`, [z.quizId]);
    const retryAt = (await lessonQuiz()).retry_at;
    expect(new Date(retryAt).getTime()).toBe(new Date(s).getTime() + 2 * 3600_000);
  });

  it('Q-14 OP160 the learner lesson carries every quiz setting the Rules and guidelines box needs', async () => {
    const z = await quizFor({ randomise_question_order: true }, [
      { type: 'single_choice', points: 2, options: [true, false] },
      { type: 'multiple_choice', points: 3, partial: true, options: [true, true, false] },
    ]);
    await admin.patch(`/api/v1/admin/quizzes/${z.quizId}`, { show_correct_answers: 'only_after_pass', show_explanations: false }).expect(200);
    const quiz = (await z.learner.get(`/api/v1/learner/courses/${z.enrolmentId}/lessons/${z.lessonId}`).expect(200)).body.content.quiz;
    expect(quiz).toMatchObject({
      question_count: 2, total_points: 5, show_correct_answers: 'only_after_pass', show_explanations: false,
      randomise_question_order: true, randomise_option_order: false, has_partial_credit: true,
    });
  });

  it('Q-15 OP160 an admin can give one more attempt once every attempt is used, and it can start at once', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    await admin.patch(`/api/v1/admin/quizzes/${z.quizId}`, { max_attempts: 1, cooldown_hours: 5, pass_mark_percent: 100 }).expect(200);
    const give = () => admin.post(`/api/v1/admin/enrolments/${z.enrolmentId}/quizzes/${z.quizId}/extra-attempt`);
    const code = (r: { body: { code?: string; error?: { code?: string } } }) => r.body.code ?? r.body.error?.code;
    expect(code(await give().expect(409))).toBe('extra_attempt_not_needed'); // attempts still left
    await takeQuiz(z, { [q.id]: [q.options[1].id] }); // failed, every attempt used
    expect(code(await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(409))).toBe('max_attempts_exceeded');
    const before = (await admin.get(`/api/v1/admin/enrolments/${z.enrolmentId}`).expect(200)).body;
    expect(before.quizzes.find((x: { quiz_id: string }) => x.quiz_id === z.quizId)).toMatchObject({
      attempts_used: 1, max_attempts: 1, extra_attempts: 0, passed: false, can_give_attempt: true,
    });
    await give().expect(201);
    const lessonQuiz = (await z.learner.get(`/api/v1/learner/courses/${z.enrolmentId}/lessons/${z.lessonId}`).expect(200)).body.content.quiz;
    expect(lessonQuiz).toMatchObject({ max_attempts: 2, retry_at: null }); // the 5-hour wait does not apply to it
    expect(code(await give().expect(409))).toBe('extra_attempt_not_needed'); // the given one is not used yet
    await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201);
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".audit_logs WHERE action = 'quiz.extra_attempt_granted' AND entity_id = $1`, [z.quizId]);
    expect(n).toBe(1);
    const [notice] = await ds.query(`SELECT action_url FROM "${SCHEMA}".notifications WHERE event_key = 'quiz_extra_attempt' AND metadata->>'quiz_id' = $1`, [z.quizId]);
    expect(notice.action_url).toBe(`/courses/${z.enrolmentId}/lessons/${z.lessonId}`);
  });

  it('Q-16 OP160 after a pass, Continue goes to the next lesson in course order (module order, then lesson order)', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    // The quiz is the last lesson of module 1 (position 1); module 2 has one lesson (position 0).
    await ds.query(`UPDATE "${SCHEMA}".lessons SET sort_order = 1 WHERE id = $1`, [z.lessonId]);
    const [{ course_id: courseId }] = await ds.query(`SELECT course_id FROM "${SCHEMA}".quizzes WHERE id = $1`, [z.quizId]);
    const mod2 = await admin.post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'M2' }).expect(201);
    const next = await admin.post(`/api/v1/admin/modules/${mod2.body.id}/lessons`, { title: 'After the quiz', content_type: 'text' }).expect(201);
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    await z.learner.patch(`/api/v1/learner/attempts/${start.attempt.id}/answers`, {
      answers: [{ question_id: q.id, selected_option_ids: [q.options[0].id] }],
    }).expect((r) => { if (r.status >= 300) throw new Error(`answers: ${r.status}`); });
    const result = (await z.learner.post(`/api/v1/learner/attempts/${start.attempt.id}/submit`).expect((r) => { if (r.status >= 300) throw new Error(`submit: ${r.status}`); })).body;
    expect(result.attempt.passed).toBe(true);
    expect(result.quiz_completion.next_lesson_id).toBe(next.body.id);
    // The same lesson the lesson page's Next button points at.
    const page = (await z.learner.get(`/api/v1/learner/courses/${z.enrolmentId}/lessons/${z.lessonId}`).expect(200)).body;
    expect(JSON.stringify(page)).toContain(`"next_lesson_id":"${next.body.id}"`);
  });

  it('Q-17 OP160 workspace Quiz defaults: a new quiz starts with them, existing quizzes keep theirs, a wrong value is refused', async () => {
    const old = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const builtIn = (await admin.get('/api/v1/admin/tenant-settings').expect(200)).body.quiz_defaults;
    expect(builtIn).toEqual({
      pass_mark_percent: 70, max_attempts: null, cooldown_hours: null, time_limit_minutes: null,
      questions_per_screen: 'one', show_correct_answers: 'always', show_explanations: true,
      randomise_question_order: false, randomise_option_order: false, allow_retake_after_pass: false,
    });
    const before = (await admin.get(`/api/v1/admin/lessons/${old.lessonId}/quiz`).expect(200)).body;
    const wanted = {
      pass_mark_percent: 80, max_attempts: 3, cooldown_hours: 2, time_limit_minutes: 15,
      questions_per_screen: 'all', show_correct_answers: 'never', show_explanations: false,
      randomise_question_order: true, randomise_option_order: true, allow_retake_after_pass: true,
    };
    const saved = (await admin.patch('/api/v1/admin/tenant-settings', { quiz_defaults: wanted }).expect(200)).body;
    expect(saved.quiz_defaults).toEqual(wanted);
    // 0 means "no limit", as on a quiz.
    expect((await admin.patch('/api/v1/admin/tenant-settings', { quiz_defaults: { time_limit_minutes: 0 } }).expect(200)).body.quiz_defaults)
      .toEqual({ ...wanted, time_limit_minutes: null });
    await admin.patch('/api/v1/admin/tenant-settings', { quiz_defaults: { pass_mark_percent: 0 } }).expect(400);
    await admin.patch('/api/v1/admin/tenant-settings', { quiz_defaults: { colour: 'red' } }).expect(400);

    // A quiz lesson made now starts with the defaults; the older quiz is unchanged.
    const [{ course_id: courseId }] = await ds.query(`SELECT course_id FROM "${SCHEMA}".quizzes WHERE id = $1`, [old.quizId]);
    const [{ id: moduleId }] = await ds.query(`SELECT id FROM "${SCHEMA}".modules WHERE course_id = $1`, [courseId]);
    const fresh = await admin.post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: 'New quiz', content_type: 'quiz' }).expect(201);
    const made = (await admin.get(`/api/v1/admin/lessons/${fresh.body.id}/quiz`).expect(200)).body;
    expect(made).toMatchObject({ ...wanted, time_limit_minutes: null });
    expect((await admin.get(`/api/v1/admin/lessons/${old.lessonId}/quiz`).expect(200)).body).toMatchObject({
      pass_mark_percent: before.pass_mark_percent, max_attempts: before.max_attempts, show_correct_answers: before.show_correct_answers,
    });
    // The Audit log gets one line per changed default (OP71: only what changed).
    const rows = await ds.query(`SELECT after_value FROM "${SCHEMA}".audit_logs WHERE action = 'settings.updated' ORDER BY created_at`);
    const quizRows = rows.map((r: { after_value: Record<string, unknown> }) => r.after_value).filter((v: Record<string, unknown>) => Object.keys(v).some((k) => k.startsWith('quiz_defaults.')));
    expect(quizRows).toHaveLength(2);
    expect(quizRows[1]).toEqual({ 'quiz_defaults.time_limit_minutes': null });
    await admin.patch('/api/v1/admin/tenant-settings', { quiz_defaults: builtIn }).expect(200); // leave the workspace as it was
  });

  it('Q-18 OP160 "Apply these settings to all quizzes in this course" copies the 10 settings only, and only in that course', async () => {
    const a = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const other = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]); // another course
    const [{ course_id: courseId }] = await ds.query(`SELECT course_id FROM "${SCHEMA}".quizzes WHERE id = $1`, [a.quizId]);
    const [{ id: moduleId }] = await ds.query(`SELECT id FROM "${SCHEMA}".modules WHERE course_id = $1`, [courseId]);
    const b = await admin.post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: 'Quiz B', content_type: 'quiz' }).expect(201);
    const c = await admin.post(`/api/v1/admin/modules/${moduleId}/lessons`, { title: 'Quiz C', content_type: 'quiz' }).expect(201);
    const quizB = (await admin.get(`/api/v1/admin/lessons/${b.body.id}/quiz`).expect(200)).body;
    await admin.patch(`/api/v1/admin/quizzes/${quizB.id}`, { instructions: 'Read the brief first.' }).expect(200);
    const settings = {
      pass_mark_percent: 90, max_attempts: 2, cooldown_hours: 1, time_limit_minutes: 10,
      questions_per_screen: 'all', show_correct_answers: 'only_after_pass', show_explanations: false,
      randomise_question_order: true, randomise_option_order: false, allow_retake_after_pass: true,
    };
    await admin.patch(`/api/v1/admin/quizzes/${a.quizId}`, settings).expect(200);
    expect((await admin.get(`/api/v1/admin/lessons/${a.lessonId}/quiz`).expect(200)).body.other_quizzes_in_course).toBe(2);
    const otherBefore = (await admin.get(`/api/v1/admin/lessons/${other.lessonId}/quiz`).expect(200)).body;

    const res = (await admin.post(`/api/v1/admin/quizzes/${a.quizId}/apply-to-course`).expect(201)).body;
    expect(res).toEqual({ updated: 2 });
    for (const id of [b.body.id, c.body.id]) {
      expect((await admin.get(`/api/v1/admin/lessons/${id}/quiz`).expect(200)).body).toMatchObject(settings);
    }
    const bAfter = (await admin.get(`/api/v1/admin/lessons/${b.body.id}/quiz`).expect(200)).body;
    expect(bAfter).toMatchObject({ title: 'Quiz B', instructions: 'Read the brief first.' });
    expect((await admin.get(`/api/v1/admin/lessons/${other.lessonId}/quiz`).expect(200)).body).toMatchObject({
      pass_mark_percent: otherBefore.pass_mark_percent, max_attempts: otherBefore.max_attempts,
    });
    const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".audit_logs WHERE action = 'quiz.settings_applied_to_course' AND entity_id = $1`, [a.quizId]);
    expect(n).toBe(1);
  });

  it('Q-19 OP154 the review of an old attempt lists only the questions that attempt had, not ones added later', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    const attemptId = await takeQuiz(z, { [q.id]: [q.options[0].id] });
    await admin.post(`/api/v1/admin/quizzes/${z.quizId}/questions`, {
      question_type: 'single_choice', question_text: 'Added later', options: [{ option_text: 'A', is_correct: true }, { option_text: 'B' }],
    }).expect(201);
    const review = (await z.learner.get(`/api/v1/learner/attempts/${attemptId}`).expect(200)).body;
    expect(review.results.map((r: { question_id: string }) => r.question_id)).toEqual([q.id]);
  });

  it('Q-20 OP154 a question worth more than 100 points is refused, as the points field says', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const body = (points: number) => ({ question_type: 'single_choice', question_text: 'Points', points, options: [{ option_text: 'A', is_correct: true }, { option_text: 'B' }] });
    await admin.post(`/api/v1/admin/quizzes/${z.quizId}/questions`, body(101)).expect(400);
    await admin.post(`/api/v1/admin/quizzes/${z.quizId}/questions`, body(100)).expect(201);
  });

  it('Q-21 OP154 renaming a quiz lesson renames its quiz, so the learner sees the new name', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    await admin.patch(`/api/v1/admin/lessons/${z.lessonId}`, { title: 'Fire safety check' }).expect(200);
    expect((await admin.get(`/api/v1/admin/lessons/${z.lessonId}/quiz`).expect(200)).body.title).toBe('Fire safety check');
    const lesson = (await z.learner.get(`/api/v1/learner/courses/${z.enrolmentId}/lessons/${z.lessonId}`).expect(200)).body;
    expect(lesson.content.quiz.title).toBe('Fire safety check');
  });

  it('Q-22 OP154 an attempt says whether questions and options are shuffled (the retake dialog words follow it)', async () => {
    const z = await quizFor({ randomise_question_order: true }, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const start = (await z.learner.post(`/api/v1/learner/quizzes/${z.quizId}/attempts`).expect(201)).body;
    expect(start.attempt).toMatchObject({ randomise_question_order: true, randomise_option_order: false });
  });

  it('Q-11 OP153 the admin quiz says which questions are answered and which options were picked', async () => {
    const z = await quizFor({}, [{ type: 'single_choice', points: 1, options: [true, false] }]);
    const [q] = z.questions;
    expect((await adminQuestion(z.lessonId, q.id)).answered).toBe(false);
    await takeQuiz(z, { [q.id]: [q.options[1].id] });
    const after = await adminQuestion(z.lessonId, q.id);
    expect(after.answered).toBe(true);
    expect(after.options.map((o: { picked: boolean }) => o.picked)).toEqual([false, true]);
  });
});
