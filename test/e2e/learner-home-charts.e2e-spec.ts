// test/e2e/learner-home-charts.e2e-spec.ts
//
// LF49 review (user 2026-11-14): learner Home gets "Your learning activity" (lessons finished per
// IST week, last 8 weeks), "Recent quiz results" (last 5, newest first, average of best scores),
// overall progress over active courses and progress per active course. Only the learner's own rows;
// cancelled courses never count.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Learner home: activity chart, quiz results, progress (LF49 review)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'homecharts';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@homecharts.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let courseNo = 0;
  let adminId = '';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;

  const newLearner = async (name: string) => {
    const email = `${name}@homecharts.test`;
    const id = (await admin.post('/api/v1/users', { email, name, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    return { id, api: await signIn(email, PW) };
  };

  /** A course with `lessons` text lessons; the user enrolled with this status. */
  const enrol = async (userId: string, status: 'active' | 'completed' | 'cancelled', lessons = 1, extra: { done?: number; total?: number; due?: string } = {}) => {
    courseNo += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Home ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lessonIds: string[] = [];
    for (let i = 0; i < lessons; i++) {
      lessonIds.push((await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: `L${i + 1}`, content_type: 'text' }).expect(201)).body.id);
    }
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, lessons_completed_count, total_required_lessons, due_date)
       VALUES ($1, $2, 'individual', $3, $4, $5, $6) RETURNING id`,
      [userId, course.body.id, status, extra.done ?? 0, extra.total ?? lessons, extra.due ?? null],
    );
    return { enrolmentId: e.id as string, courseId: course.body.id as string, lessonIds };
  };

  const finishLesson = (userId: string, c: { enrolmentId: string; courseId: string }, lessonId: string, at: string) =>
    ds.query(
      `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, completed_at)
       VALUES ($1, $2, $3, $4, 'completed', $5)`,
      [c.enrolmentId, lessonId, userId, c.courseId, at],
    );

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Home Charts Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    [{ id: adminId }] = await ds.query(`SELECT id FROM "${SCHEMA}".users WHERE name = 'Admin'`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('H-01 a new learner: 8 empty weeks, no quiz results, nothing in progress', async () => {
    const l = await newLearner('fresh');
    const home = (await l.api.get('/api/v1/learner/home').expect(200)).body;
    expect(home.weekly_lessons).toHaveLength(8);
    expect(home.weekly_lessons.every((w: { lessons: number }) => w.lessons === 0)).toBe(true);
    expect(home.quiz_results).toEqual({ recent: [], average_best_percent: null, quizzes_taken: 0 });
    expect(home.progress).toEqual({ lessons_done: 0, lessons_total: 0, active_courses: 0 });
    expect(home.course_progress).toEqual([]);
  });

  it('H-02 lessons finished per IST week: this week last; older than 8 weeks, cancelled courses and other learners left out', async () => {
    const me = await newLearner('weeks');
    const other = await newLearner('weeksother');
    const c = await enrol(me.id, 'active', 4);
    await finishLesson(me.id, c, c.lessonIds[0], new Date().toISOString());
    await finishLesson(me.id, c, c.lessonIds[1], new Date().toISOString());
    await finishLesson(me.id, c, c.lessonIds[2], new Date(Date.now() - 14 * 86_400_000).toISOString());
    await finishLesson(me.id, c, c.lessonIds[3], new Date(Date.now() - 70 * 86_400_000).toISOString()); // 10 weeks ago
    const gone = await enrol(me.id, 'cancelled', 1);
    await finishLesson(me.id, gone, gone.lessonIds[0], new Date().toISOString());
    const theirs = await enrol(other.id, 'active', 1);
    await finishLesson(other.id, theirs, theirs.lessonIds[0], new Date().toISOString());

    const weeks = (await me.api.get('/api/v1/learner/home').expect(200)).body.weekly_lessons as { week_start: string; lessons: number }[];
    expect(weeks).toHaveLength(8);
    expect(weeks[7].lessons).toBe(2);
    expect(weeks.reduce((a, w) => a + w.lessons, 0)).toBe(3);
    // Weeks start on Monday and go up one week at a time.
    for (const w of weeks) expect(new Date(`${w.week_start}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(new Date(`${weeks[7].week_start}T00:00:00Z`).getTime() - new Date(`${weeks[0].week_start}T00:00:00Z`).getTime()).toBe(49 * 86_400_000);
  });

  it('H-03 quiz results: last 5 scored attempts newest first, pass from the grader, average of best scores', async () => {
    const me = await newLearner('quizzer');
    const c = await enrol(me.id, 'active', 1);
    const [q] = await ds.query(
      `INSERT INTO "${SCHEMA}".quizzes (course_id, lesson_id, title, created_by) VALUES ($1, $2, 'Q', $3) RETURNING id`,
      [c.courseId, c.lessonIds[0], adminId],
    );
    const attempt = (n: number, score: number | null, passed: boolean | null, minsAgo: number) => ds.query(
      `INSERT INTO "${SCHEMA}".quiz_attempts (quiz_id, user_id, enrolment_id, attempt_number, total_questions, total_points, pass_mark_percent,
         score_percent, passed, status, submitted_at)
       VALUES ($1, $2, $3, $4, 5, 5, 70, $5, $6, $7, $8)`,
      [q.id, me.id, c.enrolmentId, n, score, passed, score == null ? 'in_progress' : 'submitted',
        score == null ? null : new Date(Date.now() - minsAgo * 60_000).toISOString()],
    );
    for (let n = 1; n <= 6; n++) await attempt(n, 40 + n * 5, 40 + n * 5 >= 70, 100 - n); // 45..70; newest = 70 (passed)
    await attempt(7, null, null, 0); // still in progress: not listed
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, best_score_percent)
       VALUES ($1, $2, $3, $4, 'completed', 70)`,
      [c.enrolmentId, c.lessonIds[0], me.id, c.courseId],
    );

    const qr = (await me.api.get('/api/v1/learner/home').expect(200)).body.quiz_results;
    expect(qr.recent).toHaveLength(5);
    expect(qr.recent.map((r: { score_percent: number }) => r.score_percent)).toEqual([70, 65, 60, 55, 50]);
    expect(qr.recent[0]).toMatchObject({ quiz_title: 'L1', passed: true, enrolment_id: c.enrolmentId, lesson_id: c.lessonIds[0] });
    expect(qr.recent[1].passed).toBe(false);
    expect(qr.average_best_percent).toBe(70);
    expect(qr.quizzes_taken).toBe(1);
  });

  it('H-04 overall progress and per course: active courses only, soonest due first', async () => {
    const me = await newLearner('progress');
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const later = new Date(Date.now() + 20 * 86_400_000).toISOString();
    const a = await enrol(me.id, 'active', 1, { done: 2, total: 4, due: later });
    const b = await enrol(me.id, 'active', 1, { done: 1, total: 6, due: soon });
    await enrol(me.id, 'completed', 1, { done: 5, total: 5 });
    await enrol(me.id, 'cancelled', 1, { done: 1, total: 3 });

    const home = (await me.api.get('/api/v1/learner/home').expect(200)).body;
    expect(home.progress).toEqual({ lessons_done: 3, lessons_total: 10, active_courses: 2 });
    expect(home.course_progress.map((p: { enrolment_id: string }) => p.enrolment_id)).toEqual([b.enrolmentId, a.enrolmentId]);
    expect(home.course_progress[0]).toMatchObject({ is_overdue: false });
  });

  // User 2026-11-14: the learner sidebar shows "Certificates" only when it is of use.
  describe('GET /learner/nav: show_certificates', () => {
    // OP175: the course's own switch (Settings > Issue a certificate on course completion).
    const setIssues = (courseId: string, on: boolean) =>
      ds.query(`UPDATE "${SCHEMA}".courses SET issues_certificate = $2 WHERE id = $1`, [courseId, on]);
    const setEnabled = (on: boolean) =>
      ds.query(`UPDATE public.tenants SET certificates_enabled = $2 WHERE schema_name = $1`, [SCHEMA, on]);
    const show = async (api: ReturnType<typeof client>) => (await api.get('/api/v1/learner/nav').expect(200)).body.show_certificates;

    afterEach(() => setEnabled(true));

    it('N-01 no courses, or only courses without a certificate: hidden', async () => {
      const me = await newLearner('navnone');
      expect(await show(me.api)).toBe(false);
      const c = await enrol(me.id, 'active', 1);
      await setIssues(c.courseId, false);
      expect(await show(me.api)).toBe(false);
    });

    it('N-02 a course that gives a certificate: shown; a cancelled one does not count', async () => {
      const me = await newLearner('navcourse');
      const gone = await enrol(me.id, 'cancelled', 1);
      await setIssues(gone.courseId, true);
      expect(await show(me.api)).toBe(false);
      const c = await enrol(me.id, 'active', 1);
      await setIssues(c.courseId, true);
      expect(await show(me.api)).toBe(true);
    });

    it('N-03 holds a certificate even though the course no longer gives one: shown; revoked does not count', async () => {
      const me = await newLearner('navheld');
      const c = await enrol(me.id, 'completed', 1);
      await setIssues(c.courseId, false);
      const [cert] = await ds.query(
        `INSERT INTO "${SCHEMA}".certificates (certificate_id, enrolment_id, user_id, course_id, certificate_type,
           learner_name_snapshot, course_title_snapshot, tenant_name_snapshot, is_revoked)
         VALUES ('ELV-NAV0-TEST-0001', $1, $2, $3, 'completion', 'navheld', 'Course', 'Home Charts Corp', true) RETURNING id`,
        [c.enrolmentId, me.id, c.courseId],
      );
      expect(await show(me.api)).toBe(false); // revoked only
      await ds.query(`UPDATE "${SCHEMA}".certificates SET is_revoked = false WHERE id = $1`, [cert.id]);
      expect(await show(me.api)).toBe(true);
    });

    it('N-04 certificates switched off for the workspace: hidden for everyone', async () => {
      const me = await newLearner('navoff');
      const c = await enrol(me.id, 'active', 1);
      await setIssues(c.courseId, true);
      expect(await show(me.api)).toBe(true);
      await setEnabled(false);
      expect(await show(me.api)).toBe(false);
    });

    it('N-05 OP175 the course switch turned off in Settings hides the menu; on again shows it', async () => {
      const me = await newLearner('navswitch');
      const c = await enrol(me.id, 'active', 1);
      expect(await show(me.api)).toBe(true);
      await admin.patch(`/api/v1/admin/courses/${c.courseId}`, { issues_certificate: false }).expect(200);
      expect(await show(me.api)).toBe(false);
      await admin.patch(`/api/v1/admin/courses/${c.courseId}`, { issues_certificate: true }).expect(200);
      expect(await show(me.api)).toBe(true);
    });
  });
});
