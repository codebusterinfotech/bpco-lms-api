// test/e2e/course-change-progress.e2e-spec.ts
//
// OP163 audit fixes, batch 1: what happens to learners when an admin changes a live course.
// OP170 (DEC-218 Q5): a lesson the learner has completed is never locked again by a drip change.
// OP203 (DEC-218 Q10 item 4): "Resume lesson" never sends the learner to a locked lesson.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Course changes and learner progress (OP163 batch 1)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'coursechange';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@coursechange.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let courseNo = 0;
  let learnerNo = 0;

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  type Client = ReturnType<typeof client>;
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: Client;
  const code = (res: request.Response) => res.body.error?.code ?? res.body.code;

  /** A course: one entry per module, each a list of lesson types ('text' or 'quiz'). Returns lesson ids in order. */
  const makeCourse = async (modules: Array<Array<'text' | 'quiz'>>) => {
    courseNo += 1;
    const courseId = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Change ${courseNo}`, short_description: 'x' }).expect(201)).body.id as string;
    const moduleIds: string[] = [];
    const lessons: string[] = [];
    const quiz = new Map<string, { quizId: string; questionId: string; rightId: string }>();
    for (const [mi, types] of modules.entries()) {
      const modId = (await admin.post(`/api/v1/admin/courses/${courseId}/modules`, { title: `M${mi + 1}` }).expect(201)).body.id as string;
      moduleIds.push(modId);
      for (const [li, type] of types.entries()) {
        const id = (await admin.post(`/api/v1/admin/modules/${modId}/lessons`, { title: `M${mi + 1}L${li + 1}`, content_type: type }).expect(201)).body.id as string;
        lessons.push(id);
        if (type === 'quiz') {
          const [{ id: quizId }] = await ds.query(`SELECT id FROM "${SCHEMA}".quizzes WHERE lesson_id = $1`, [id]);
          const [q] = await ds.query(`INSERT INTO "${SCHEMA}".quiz_questions (quiz_id, question_type, question_text) VALUES ($1, 'single_choice', 'Pick') RETURNING id`, [quizId]);
          const [right] = await ds.query(`INSERT INTO "${SCHEMA}".quiz_question_options (question_id, option_text, is_correct) VALUES ($1, 'Right', true) RETURNING id`, [q.id]);
          quiz.set(id, { quizId, questionId: q.id, rightId: right.id });
        }
      }
    }
    return { courseId, moduleIds, lessons, quiz };
  };

  /** A new learner enrolled on the course, with helpers bound to that enrolment. */
  const learnerOn = async (courseId: string) => {
    learnerNo += 1;
    const email = `learner${learnerNo}@coursechange.test`;
    const userId = (await admin.post('/api/v1/users', { email, name: `L${learnerNo}`, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    const c = await signIn(email, PW);
    const [{ id: enrolmentId }] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [userId, courseId],
    );
    const url = (lessonId: string) => `/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}`;
    return {
      c, userId, enrolmentId: enrolmentId as string,
      open: async (lessonId: string) => (await c.get(url(lessonId)).expect(200)).body,
      position: (lessonId: string) => c.patch(`${url(lessonId)}/position`, { scrolled_to_bottom: true }),
      complete: (lessonId: string) => c.post(`${url(lessonId)}/complete`, {}),
      /** Open, read to the end and mark complete (a text lesson). */
      finish: async (lessonId: string) => {
        await c.get(url(lessonId)).expect(200);
        await c.patch(`${url(lessonId)}/position`, { scrolled_to_bottom: true }).expect(200);
        await c.post(`${url(lessonId)}/complete`, {}).expect(200);
      },
      /** Start, answer right and submit a quiz lesson's quiz. */
      pass: async (q: { quizId: string; questionId: string; rightId: string }) => {
        const attemptId = (await c.post(`/api/v1/learner/quizzes/${q.quizId}/attempts`).expect(201)).body.attempt.id;
        await c.patch(`/api/v1/learner/attempts/${attemptId}/answers`, { answers: [{ question_id: q.questionId, selected_option_ids: [q.rightId] }] }).expect(204);
        await c.post(`/api/v1/learner/attempts/${attemptId}/submit`).expect(200);
        const [lp] = await ds.query(
          `SELECT lp.status FROM "${SCHEMA}".lesson_progress lp JOIN "${SCHEMA}".quizzes q ON q.lesson_id = lp.lesson_id WHERE q.id = $1 AND lp.enrolment_id = $2`,
          [q.quizId, enrolmentId],
        );
        expect(lp?.status).toBe('completed');
      },
      detail: async () => (await c.get(`/api/v1/learner/courses/${enrolmentId}`).expect(200)).body,
      homeLesson: async () => {
        const home = (await c.get('/api/v1/learner/home').expect(200)).body;
        return home.continue_learning.find((x: { enrolment_id: string }) => x.enrolment_id === enrolmentId)?.current_lesson?.id as string | undefined;
      },
    };
  };
  const lockOf = (detail: { modules: Array<{ lessons: Array<{ id: string; locked: boolean; lock_reason: string | null }> }> }, lessonId: string) =>
    detail.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)!;
  const setDrip = (courseId: string, body: object) => admin.patch(`/api/v1/admin/courses/${courseId}`, body).expect(200);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Course Change Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  // ---- OP169 -----------------------------------------------------------------
  // Changing Required, adding a lesson or moving one re-rolls every enrolment at once (as delete
  // and restore do since OP96): percent, module counts, completion with its notification.

  const enrolmentRow = async (id: string) =>
    (await ds.query(`SELECT status, progress_percent::float p, lessons_completed_count n, total_required_lessons t FROM "${SCHEMA}".enrolments WHERE id = $1`, [id]))[0] as { status: string; p: number; n: number; t: number };
  const completedNotices = async (userId: string) =>
    (await ds.query(`SELECT COUNT(*)::int c FROM "${SCHEMA}".notifications WHERE user_id = $1 AND event_key = 'course_completed'`, [userId]))[0].c as number;
  const setRequired = (lessonId: string, isRequired: boolean) => admin.patch(`/api/v1/admin/lessons/${lessonId}`, { is_required: isRequired }).expect(200);

  it('OP169-E1 switching the last unfinished lesson to Optional completes a learner who did the rest, with the notification', async () => {
    const k = await makeCourse([['text', 'text', 'text']]);
    const [l1, l2, l3] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(l1);
    await me.finish(l2);
    expect(await enrolmentRow(me.enrolmentId)).toMatchObject({ status: 'active', n: 2, t: 3 });

    await setRequired(l3, false);

    expect(await enrolmentRow(me.enrolmentId)).toMatchObject({ status: 'completed', p: 100, n: 2, t: 2 });
    expect(await completedNotices(me.userId)).toBe(1);
  });

  it('OP169-E2 switching Required off and on moves an in-progress learner\'s percent both ways', async () => {
    const k = await makeCourse([['text', 'text', 'text']]);
    const [l1, l2] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(l1);
    expect((await enrolmentRow(me.enrolmentId)).p).toBeCloseTo(33.33, 2);

    await setRequired(l2, false);
    expect(await enrolmentRow(me.enrolmentId)).toMatchObject({ status: 'active', p: 50, t: 2 });
    await setRequired(l2, true);
    expect((await enrolmentRow(me.enrolmentId))).toMatchObject({ status: 'active', t: 3 });
    expect((await enrolmentRow(me.enrolmentId)).p).toBeCloseTo(33.33, 2);
  });

  it('OP169-E3 a new required lesson lowers the percent (80% to 67%); a completed learner stays completed; an optional one changes nothing', async () => {
    const k = await makeCourse([['text', 'text', 'text', 'text', 'text']]);
    const busy = await learnerOn(k.courseId);
    for (const id of k.lessons.slice(0, 4)) await busy.finish(id);
    const done = await learnerOn(k.courseId);
    for (const id of k.lessons) await done.finish(id);
    expect((await enrolmentRow(busy.enrolmentId)).p).toBe(80);

    await admin.post(`/api/v1/admin/modules/${k.moduleIds[0]}/lessons`, { title: 'New required', content_type: 'text' }).expect(201);
    expect((await enrolmentRow(busy.enrolmentId)).p).toBeCloseTo(66.67, 2);
    expect(await enrolmentRow(done.enrolmentId)).toMatchObject({ status: 'completed', p: 100, t: 5, n: 5 }); // OP96 stays completed; OP245 keeps 100%

    await admin.post(`/api/v1/admin/modules/${k.moduleIds[0]}/lessons`, { title: 'New optional', content_type: 'text', is_required: false }).expect(201);
    expect(await enrolmentRow(busy.enrolmentId)).toMatchObject({ t: 6, n: 4 });
  });

  // ---- OP245 (user 2026-12-07 a): a finished enrolment is a record. Course changes recount only
  // active enrolments; a completed one keeps 100%, a cancelled one keeps the percent it ended on.

  it('OP245-E1 a completed enrolment keeps 100%: new required lesson, Required switch, and the learner finishing the new lesson', async () => {
    const k = await makeCourse([['text', 'text', 'text']]);
    const done = await learnerOn(k.courseId);
    for (const id of k.lessons) await done.finish(id);
    expect(await enrolmentRow(done.enrolmentId)).toMatchObject({ status: 'completed', p: 100, t: 3, n: 3 });

    const added = (await admin.post(`/api/v1/admin/modules/${k.moduleIds[0]}/lessons`, { title: 'Added later', content_type: 'text' }).expect(201)).body.id as string;
    expect(await enrolmentRow(done.enrolmentId)).toMatchObject({ status: 'completed', p: 100, t: 3, n: 3 });
    await setRequired(k.lessons[0], false);
    expect(await enrolmentRow(done.enrolmentId)).toMatchObject({ status: 'completed', p: 100, t: 3, n: 3 });

    // Reviewing a completed course is still allowed; finishing the new lesson keeps the record as it was.
    await done.finish(added);
    expect(await enrolmentRow(done.enrolmentId)).toMatchObject({ status: 'completed', p: 100, t: 3, n: 3 });
    expect(await completedNotices(done.userId)).toBe(1);
  });

  it('OP245-E2 a cancelled enrolment keeps the percent it ended on; the active learner beside it is recounted', async () => {
    const k = await makeCourse([['text', 'text', 'text', 'text', 'text']]);
    const ended = await learnerOn(k.courseId);
    const busy = await learnerOn(k.courseId);
    for (const id of k.lessons.slice(0, 4)) { await ended.finish(id); await busy.finish(id); }
    await admin.post(`/api/v1/admin/enrolments/${ended.enrolmentId}/cancel`, { reason: 'OP245 check' }).expect(201);
    expect(await enrolmentRow(ended.enrolmentId)).toMatchObject({ status: 'cancelled', p: 80, t: 5, n: 4 });

    await admin.post(`/api/v1/admin/modules/${k.moduleIds[0]}/lessons`, { title: 'Added later', content_type: 'text' }).expect(201);
    expect(await enrolmentRow(ended.enrolmentId)).toMatchObject({ status: 'cancelled', p: 80, t: 5, n: 4 });
    expect((await enrolmentRow(busy.enrolmentId)).p).toBeCloseTo(66.67, 2);
  });

  it('OP169-E4 moving a lesson to another module updates the learner\'s module counts at once', async () => {
    const k = await makeCourse([['text', 'text'], ['text']]);
    const a2 = k.lessons[1];
    const me = await learnerOn(k.courseId);
    await me.finish(a2);
    const counts = async () => (await me.detail()).modules.map((m: { lessons_completed: number; total_required_lessons: number }) => [m.lessons_completed, m.total_required_lessons]);
    expect(await counts()).toEqual([[1, 2], [0, 1]]);

    await admin.patch(`/api/v1/admin/lessons/${a2}/move`, { target_module_id: k.moduleIds[1] }).expect(200);

    expect(await counts()).toEqual([[0, 1], [1, 2]]);
  });

  // ---- OP176 -----------------------------------------------------------------
  // DEC-218 Q11: a course needs at least one required lesson, or no learner can ever complete it.

  const publishCheck = async (courseId: string) =>
    (await admin.get(`/api/v1/admin/courses/${courseId}/publish-readiness`).expect(200)).body as {
      ready: boolean; blocking_issues: Array<{ code: string; message: string }>;
      checklist: Array<{ title: string; gates: Array<{ label: string; status: string }> }>;
    };
  const requiredGate = (check: Awaited<ReturnType<typeof publishCheck>>) =>
    check.checklist.flatMap((s) => s.gates).find((g) => g.label === 'At least one lesson must be required');
  const impact = async (courseId: string, action: 'delete_lesson' | 'delete_module', targetId: string) =>
    (await admin.post(`/api/v1/admin/courses/${courseId}/destructive-impact`, { action, target_id: targetId }).expect(200)).body as { can_delete: boolean; blocked_reason: string | null };
  const publish = async (courseId: string) => {
    await admin.patch(`/api/v1/admin/courses/${courseId}`, { cover_image_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==' }).expect(200);
    for (const id of (await ds.query(`SELECT l.id FROM "${SCHEMA}".lessons l WHERE l.course_id = $1 AND l.content_type = 'text'`, [courseId])) as Array<{ id: string }>)
      await ds.query(`UPDATE "${SCHEMA}".lesson_text SET content_html = '<p>Read me.</p>' WHERE lesson_id = $1`, [id.id]);
    await admin.post(`/api/v1/admin/courses/${courseId}/publish`).expect(200);
  };

  it('OP176-E1 publishing needs at least one required lesson: a blocking issue and a red checklist row', async () => {
    const k = await makeCourse([['text', 'text']]);
    for (const id of k.lessons) await setRequired(id, false);
    const check = await publishCheck(k.courseId);
    expect(check.ready).toBe(false);
    expect(check.blocking_issues.map((i) => i.code)).toContain('required_lesson_missing');
    expect(requiredGate(check)?.status).toBe('fail');
    expect(code(await admin.post(`/api/v1/admin/courses/${k.courseId}/publish`).expect(422))).toBe('publish_validation_failed');

    await setRequired(k.lessons[0], true);
    const ok = await publishCheck(k.courseId);
    expect(ok.blocking_issues.map((i) => i.code)).not.toContain('required_lesson_missing');
    expect(requiredGate(ok)?.status).toBe('pass');
  });

  it('OP176-E2 on a published course the last required lesson cannot be switched to Optional or deleted', async () => {
    const k = await makeCourse([['text', 'text']]);
    const [l1, l2] = k.lessons;
    await setRequired(l2, false);
    await publish(k.courseId);

    const off = await admin.patch(`/api/v1/admin/lessons/${l1}`, { is_required: false }).expect(409);
    expect(code(off)).toBe('last_required_lesson');
    expect(off.body.error?.message ?? off.body.message).toBe('A published course needs at least one required lesson, or no learner can complete it. Make another lesson required first.');
    expect(code(await admin.delete(`/api/v1/admin/lessons/${l1}`).expect(409))).toBe('last_required_lesson');
    // The builder's delete dialog is told the same before the admin clicks Delete.
    expect((await impact(k.courseId, 'delete_lesson', l1))).toMatchObject({ can_delete: false, blocked_reason: 'last_required_lesson' });
    expect((await impact(k.courseId, 'delete_lesson', l2))).toMatchObject({ can_delete: true, blocked_reason: null });
    expect((await ds.query(`SELECT is_required, deleted_at FROM "${SCHEMA}".lessons WHERE id = $1`, [l1]))[0]).toEqual({ is_required: true, deleted_at: null });

    // With another required lesson it is allowed.
    await setRequired(l2, true);
    await setRequired(l1, false);
  });

  it('OP176-E3 on a published course a module holding every required lesson cannot be deleted; a draft course is not blocked', async () => {
    const k = await makeCourse([['text'], ['text']]);
    const [a] = k.lessons;
    await setRequired(a, false);
    await publish(k.courseId);
    expect(code(await admin.delete(`/api/v1/admin/modules/${k.moduleIds[1]}`).expect(409))).toBe('last_required_lesson');
    expect((await impact(k.courseId, 'delete_module', k.moduleIds[1]))).toMatchObject({ can_delete: false, blocked_reason: 'last_required_lesson' });
    await admin.delete(`/api/v1/admin/modules/${k.moduleIds[0]}`).expect(204); // only optional lessons in it

    const draft = await makeCourse([['text']]);
    await setRequired(draft.lessons[0], false);
    await admin.delete(`/api/v1/admin/lessons/${draft.lessons[0]}`).expect(204);
  });

  // ---- OP179 -----------------------------------------------------------------
  // Every learner write has the same checks: the enrolment's end date and the drip lock.

  const lessonStatus = async (lessonId: string, enrolmentId: string) =>
    (await ds.query(`SELECT status FROM "${SCHEMA}".lesson_progress WHERE lesson_id = $1 AND enrolment_id = $2`, [lessonId, enrolmentId]))[0]?.status as string | undefined;
  /** A completed enrolment whose end date has passed, before the hourly job closes it. */
  const pastEndDate = (enrolmentId: string) =>
    ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'completed', completed_at = now() - interval '2 days', expires_at = now() - interval '1 hour' WHERE id = $1`, [enrolmentId]);

  it('OP179-E1 Mark complete after the end date is refused, like saving position', async () => {
    const k = await makeCourse([['text', 'text']]);
    const [l1, l2] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(l1);
    await me.open(l2);
    await me.position(l2).expect(200);
    await pastEndDate(me.enrolmentId);

    expect(code(await me.complete(l2).expect(409))).toBe('enrolment_not_active');
    expect(await lessonStatus(l2, me.enrolmentId)).not.toBe('completed');
  });

  it('OP179-E2 quiz answers and submit on a lesson that became locked are refused; nothing completes', async () => {
    const k = await makeCourse([['text', 'quiz']]);
    const [, q2] = k.lessons;
    const q = k.quiz.get(q2)!;
    const me = await learnerOn(k.courseId);
    const attemptId = (await me.c.post(`/api/v1/learner/quizzes/${q.quizId}/attempts`).expect(201)).body.attempt.id;

    await setDrip(k.courseId, { drip_mode: 'sequential_lesson' }); // L1 not done: the quiz locks

    expect(code(await me.c.patch(`/api/v1/learner/attempts/${attemptId}/answers`, { answers: [{ question_id: q.questionId, selected_option_ids: [q.rightId] }] }).expect(409))).toBe('lesson_locked');
    expect(code(await me.c.post(`/api/v1/learner/attempts/${attemptId}/submit`).expect(409))).toBe('lesson_locked');
    expect(await lessonStatus(q2, me.enrolmentId)).not.toBe('completed');
  });

  it('OP179-E3 a timed-out attempt on a locked quiz lesson is closed but does not complete the lesson', async () => {
    const k = await makeCourse([['text', 'quiz']]);
    const [, q2] = k.lessons;
    const q = k.quiz.get(q2)!;
    const me = await learnerOn(k.courseId);
    await ds.query(`UPDATE "${SCHEMA}".quizzes SET time_limit_minutes = 5 WHERE id = $1`, [q.quizId]);
    // Grading counts the questions that existed when the attempt started, so the question is older still.
    await ds.query(`UPDATE "${SCHEMA}".quiz_questions SET created_at = now() - interval '2 hours' WHERE quiz_id = $1`, [q.quizId]);
    const attemptId = (await me.c.post(`/api/v1/learner/quizzes/${q.quizId}/attempts`).expect(201)).body.attempt.id;
    await me.c.patch(`/api/v1/learner/attempts/${attemptId}/answers`, { answers: [{ question_id: q.questionId, selected_option_ids: [q.rightId] }] }).expect(204);

    await setDrip(k.courseId, { drip_mode: 'sequential_lesson' });
    await ds.query(`UPDATE "${SCHEMA}".quiz_attempts SET started_at = now() - interval '1 hour' WHERE id = $1`, [attemptId]);

    await me.c.get(`/api/v1/learner/attempts/${attemptId}`).expect(200); // grades the timed-out attempt
    expect((await ds.query(`SELECT status FROM "${SCHEMA}".quiz_attempts WHERE id = $1`, [attemptId]))[0].status).toBe('timed_out');
    expect(await lessonStatus(q2, me.enrolmentId)).not.toBe('completed');
  });

  it('OP179-E4 quiz start, answers and submit after the end date are refused', async () => {
    const k = await makeCourse([['quiz', 'quiz']]);
    const [q1, q2] = k.lessons;
    const me = await learnerOn(k.courseId);
    const attemptId = (await me.c.post(`/api/v1/learner/quizzes/${k.quiz.get(q1)!.quizId}/attempts`).expect(201)).body.attempt.id;
    await pastEndDate(me.enrolmentId);

    expect(code(await me.c.post(`/api/v1/learner/quizzes/${k.quiz.get(q2)!.quizId}/attempts`))).toBe('enrolment_not_active');
    const q = k.quiz.get(q1)!;
    expect(code(await me.c.patch(`/api/v1/learner/attempts/${attemptId}/answers`, { answers: [{ question_id: q.questionId, selected_option_ids: [q.rightId] }] }))).toBe('enrolment_not_active');
    expect(code(await me.c.post(`/api/v1/learner/attempts/${attemptId}/submit`))).toBe('enrolment_not_active');
    expect(await lessonStatus(q1, me.enrolmentId)).not.toBe('completed');
  });

  // ---- OP170 -----------------------------------------------------------------

  it('OP170-E1 after a switch to Sequential by lesson, completed lessons (and a passed quiz) stay open; unfinished ones follow the rule', async () => {
    const k = await makeCourse([['text', 'text', 'text', 'quiz']]);
    const [l1, l2, l3, q4] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(l2);
    await me.pass(k.quiz.get(q4)!);

    await setDrip(k.courseId, { drip_mode: 'sequential_lesson' });

    const d = await me.detail();
    expect(lockOf(d, l1).locked).toBe(false);
    expect(lockOf(d, l2).locked).toBe(false);
    expect(lockOf(d, l3)).toMatchObject({ locked: true, lock_reason: 'prev_lesson_incomplete' });
    expect(lockOf(d, q4).locked).toBe(false);
    // The completed lesson opens with its content, and its saves are accepted.
    expect((await me.open(l2)).locked).toBe(false);
    await me.position(l2).expect(200);
    await me.complete(l2).expect(200);
    // The passed quiz is not refused as locked (a retake follows the quiz's own rules).
    const retake = await me.c.post(`/api/v1/learner/quizzes/${k.quiz.get(q4)!.quizId}/attempts`);
    expect(code(retake)).not.toBe('lesson_locked');
    // The unfinished lesson is still locked.
    expect((await me.open(l3)).locked).toBe(true);
    expect(code(await me.position(l3).expect(409))).toBe('lesson_locked');
  });

  it('OP170-E2 after a switch to Scheduled, a completed lesson stays open while an unfinished one waits for its date', async () => {
    const k = await makeCourse([['text'], ['text', 'text']]);
    const [, m2a, m2b] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(m2a);

    await admin.patch(`/api/v1/admin/modules/${k.moduleIds[1]}`, { unlock_offset_days: 30 }).expect(200);
    await setDrip(k.courseId, { drip_mode: 'scheduled', schedule_granularity: 'module', schedule_date_mode: 'relative_enrolment' });

    const d = await me.detail();
    expect(lockOf(d, m2a).locked).toBe(false);
    expect(lockOf(d, m2b)).toMatchObject({ locked: true, lock_reason: 'unlocks_on_date' });
    await me.position(m2a).expect(200);
  });

  it('OP170-E3 a closed enrolment still follows "After access ends": None locks even completed lessons', async () => {
    const k = await makeCourse([['text', 'text']]);
    const [l1] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(l1);
    await admin.patch(`/api/v1/admin/courses/${k.courseId}`, { closed_access: 'none' }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'cancelled' WHERE id = $1`, [me.enrolmentId]);

    expect(lockOf(await me.detail(), l1)).toMatchObject({ locked: true, lock_reason: 'access_ended' });
  });

  it('OP170-E4 the course detail says how many learners are enrolled, so Settings can ask before a drip change', async () => {
    const k = await makeCourse([['text']]);
    expect((await admin.get(`/api/v1/admin/courses/${k.courseId}`).expect(200)).body.enrolment_count).toBe(0);
    const me = await learnerOn(k.courseId);
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'cancelled' WHERE id = $1`, [me.enrolmentId]);
    await learnerOn(k.courseId);
    // Every enrolment counts, ended ones too: their completed lessons are kept as well.
    expect((await admin.get(`/api/v1/admin/courses/${k.courseId}`).expect(200)).body.enrolment_count).toBe(2);
    expect((await admin.patch(`/api/v1/admin/courses/${k.courseId}`, { drip_mode: 'sequential_lesson' }).expect(200)).body.enrolment_count).toBe(2);
  });

  // ---- OP203 -----------------------------------------------------------------

  it('OP203-E1 the last opened lesson became locked: Resume (course page and Home) goes to the first open, unfinished lesson', async () => {
    const k = await makeCourse([['text', 'text', 'text']]);
    const [l1, , l3] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.open(l3); // last opened, not done

    await setDrip(k.courseId, { drip_mode: 'sequential_lesson' });

    expect((await me.detail()).enrolment.resume_lesson_id).toBe(l1);
    expect(await me.homeLesson()).toBe(l1);
  });

  it('OP203-E2 nothing unfinished is open: Resume goes to the first unfinished lesson, which shows its lock page', async () => {
    const k = await makeCourse([['text'], ['text', 'text']]);
    const [l1, m2a, m2b] = k.lessons;
    const me = await learnerOn(k.courseId);
    await me.finish(l1);
    await me.open(m2b); // last opened, not done

    await admin.patch(`/api/v1/admin/modules/${k.moduleIds[1]}`, { unlock_offset_days: 30 }).expect(200);
    await setDrip(k.courseId, { drip_mode: 'scheduled', schedule_granularity: 'module', schedule_date_mode: 'relative_enrolment' });

    expect((await me.detail()).enrolment.resume_lesson_id).toBe(m2a);
    expect(await me.homeLesson()).toBe(m2a);
    expect((await me.open(m2a)).locked).toBe(true);
  });
});
