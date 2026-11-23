// test/e2e/audit-changes.e2e-spec.ts
//
// OP71 (DEC-186) part 2c: the "Changes" tab records the actions that changed things but were not
// recorded before (settings, certificate setup, enrolments, quiz, course order, lesson settings,
// exports, our side's actions), with the person's role at the time and the course of the row.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, signedInternal, testCategoryId, useInternalTestKey } from './helpers';

type Row = {
  action: string;
  category: string;
  actor_label: string | null;
  actor_role: string | null;
  user_id: string | null;
  course_id: string | null;
  entity_label: string | null;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
  details: Record<string, unknown> | null;
};

describe('Audit log: changes recorded (OP71 part 2c)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let tenantId = '';
  const SUB = 'auditchg';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@auditchg.test', password: 'Admin@12345' };
  const PW = 'Person@12345';
  let cookie = '';

  const http = () => request(app.getHttpServer());
  const as = (c: string) => ({
    get: (url: string) => http().get(`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', c),
    post: (url: string, body: object = {}) => http().post(`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', c).send(body),
    patch: (url: string, body: object = {}) => http().patch(`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', c).send(body),
    del: (url: string) => http().delete(`/api/v1${url}`).set('Host', hostFor(SUB)).set('Cookie', c),
  });
  const admin = () => as(cookie);
  const signIn = async (email: string, password: string) =>
    cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  const changes = (action: string): Promise<Row[]> =>
    ds.query(`SELECT * FROM "${SCHEMA}".audit_logs WHERE action = $1 ORDER BY created_at, id`, [action]);
  const person = async (email: string, name: string, roles: string[]) =>
    (await admin().post('/users', { email, name, roles, password: PW, mustChangePassword: false }).expect(201)).body.id as string;
  const course = async (title: string, c = cookie) =>
    (await as(c).post('/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'Short' }).expect(201)).body.id as string;

  beforeAll(async () => {
    useInternalTestKey();
    app = await createTestApp();
    ds = app.get(DataSource);
    const t = await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Audit Changes Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Asha Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    tenantId = t.id;
    cookie = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('AC-01 settings: one row with only the changed field, the admin role; no row when nothing changed', async () => {
    await admin().patch('/admin/tenant-settings', { allow_lesson_delete_with_progress: true, require_admin_2fa: false }).expect(200);
    await admin().patch('/admin/tenant-settings', { allow_lesson_delete_with_progress: true }).expect(200);
    const rows = await changes('settings.updated');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      category: 'tenant_config',
      actor_role: 'tenant_admin',
      before_value: { allow_lesson_delete_with_progress: false },
      after_value: { allow_lesson_delete_with_progress: true },
    });
  });

  it('AC-02 certificate setup: template edit, signatory added, edited and removed', async () => {
    const first = (await admin().post('/admin/certificate-signatories', { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201)).body;
    const second = (await admin().post('/admin/certificate-signatories', { full_name: 'Ravi Rao', designation: 'Head' }).expect(201)).body;
    await admin().patch(`/admin/certificate-signatories/${second.id}`, { designation: 'Head of Training' }).expect(200);
    await admin().del(`/admin/certificate-signatories/${second.id}`).expect(200);
    await admin().patch('/admin/certificate-templates', { title: 'Award of Completion' }).expect(200);

    expect((await changes('certificate_signatory.added')).map((r) => r.entity_label)).toEqual(['Priya Shah', 'Ravi Rao']);
    expect((await changes('certificate_signatory.updated'))[0]).toMatchObject({
      entity_label: 'Ravi Rao',
      before_value: { designation: 'Head' },
      after_value: { designation: 'Head of Training' },
    });
    expect((await changes('certificate_signatory.removed'))[0]).toMatchObject({ entity_label: 'Ravi Rao', category: 'certificate' });
    const tpl = (await changes('certificate_template.updated')).at(-1)!;
    expect(tpl.after_value).toMatchObject({ title: 'Award of Completion' });
    expect(tpl.before_value).toHaveProperty('title');
    expect(first.id).toBeTruthy();
  });

  it('AC-03 enrolments: enrolled (learner names, course), due date, cancel with reason, re-enrol, reminder', async () => {
    const courseId = await course('Safety Basics');
    await ds.query(`UPDATE "${SCHEMA}".courses SET status = 'published' WHERE id = $1`, [courseId]);
    const meera = await person('meera@auditchg.test', 'Meera Patel', ['learner']);
    await admin().post('/admin/enrolments', { course_id: courseId, targets: { user_ids: [meera] }, due_date_mode: 'none' }).expect(201);
    const [assigned] = await changes('enrolment.assigned');
    expect(assigned).toMatchObject({ category: 'enrolment', course_id: courseId, entity_label: 'Safety Basics', actor_role: 'tenant_admin' });
    expect(assigned.details).toMatchObject({ enrolled: 1, learners: 'Meera Patel' });

    const [{ id: enrolmentId }] = await ds.query(`SELECT id FROM "${SCHEMA}".enrolments WHERE user_id = $1 AND course_id = $2`, [meera, courseId]);
    await admin().patch(`/admin/enrolments/${enrolmentId}/due-date`, { due_date_mode: 'relative', due_date_value: 14 }).expect(200);
    const [due] = await changes('enrolment.due_date_changed');
    expect(due).toMatchObject({ course_id: courseId, entity_label: 'Safety Basics → Meera Patel', before_value: { due_date: null } });
    expect(due.after_value?.due_date).toBeTruthy();

    await admin().post(`/admin/enrolments/${enrolmentId}/remind`).expect(201);
    expect((await changes('enrolment.reminder_sent'))[0]).toMatchObject({ course_id: courseId });

    await admin().post(`/admin/enrolments/${enrolmentId}/cancel`, { reason: 'Left the team' }).expect(201);
    expect((await changes('enrolment.cancelled'))[0]).toMatchObject({
      course_id: courseId,
      before_value: { status: 'active' },
      after_value: { status: 'cancelled' },
      details: { reason: 'Left the team' },
    });

    await admin().post(`/admin/enrolments/${enrolmentId}/re-enrol`, { due_date_mode: 'none' }).expect(201);
    expect((await changes('enrolment.re_enrolled'))[0]).toMatchObject({ course_id: courseId, entity_label: 'Safety Basics → Meera Patel', details: { progress_kept: false } });
  });

  it('AC-04 quiz: settings, question added, edited, reordered and deleted, all with the course', async () => {
    const courseId = await course('Quiz Course');
    const mod = (await admin().post(`/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await admin().post(`/admin/modules/${mod.id}/lessons`, { title: 'Check', content_type: 'quiz' }).expect(201)).body;
    const quiz = (await admin().get(`/admin/lessons/${lesson.id}/quiz`).expect(200)).body;
    const quizId: string = quiz.id;
    await admin().patch(`/admin/quizzes/${quizId}`, { pass_mark_percent: 80 }).expect(200);
    const q = (opts: string[]) => ({ question_type: 'single_choice', question_text: opts[0], points: 1, options: [{ option_text: 'A', is_correct: true }, { option_text: 'B', is_correct: false }] });
    await admin().post(`/admin/quizzes/${quizId}/questions`, q(['First?'])).expect(201);
    const added = await admin().post(`/admin/quizzes/${quizId}/questions`, q(['Second?'])).expect(201);
    const ids: string[] = (added.body.questions ?? []).map((x: { id: string }) => x.id);
    await admin().patch(`/admin/quizzes/${quizId}/questions/${ids[1]}`, q(['Second, edited?'])).expect(200);
    await admin().patch(`/admin/quizzes/${quizId}/questions/reorder`, { order: [ids[1], ids[0]] }).expect(200);
    await admin().del(`/admin/quizzes/${quizId}/questions/${ids[0]}`).expect(200);

    const settings = await changes('quiz.settings_updated');
    expect(settings).toHaveLength(1);
    expect(settings[0]).toMatchObject({ category: 'quiz', course_id: courseId, after_value: { passMarkPercent: 80 } });
    for (const a of ['quiz.question_added', 'quiz.question_updated', 'quiz.questions_reordered', 'quiz.question_deleted']) {
      const rows = (await changes(a)).filter((r) => r.course_id === courseId);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0].category).toBe('quiz');
    }
    expect((await changes('quiz.question_updated'))[0]).toMatchObject({ before_value: { question: 'Second?' }, after_value: { question: 'Second, edited?' } });
  });

  it('AC-05 course order: who changed it, before and after; the instructor row says instructor', async () => {
    const before = await changes('courses.reordered');
    const ids: string[] = (await ds.query(`SELECT id FROM "${SCHEMA}".courses WHERE deleted_at IS NULL ORDER BY sort_order, id`)).map((r: { id: string }) => r.id);
    await admin().patch('/admin/courses/reorder', { order: [...ids].reverse() }).expect(200);
    const rows = await changes('courses.reordered');
    expect(rows).toHaveLength(before.length + 1);
    const row = rows.at(-1)!;
    expect(row).toMatchObject({ category: 'course', actor_role: 'tenant_admin', details: { reordered: 'all courses' } });
    expect(row.before_value?.order).not.toEqual(row.after_value?.order);

    // Same order again: nothing changed, no row.
    await admin().patch('/admin/courses/reorder', { order: [...ids].reverse() }).expect(200);
    expect(await changes('courses.reordered')).toHaveLength(before.length + 1);

    // An instructor's own course: the row saves the instructor role.
    await person('ins@auditchg.test', 'Ira Instructor', ['instructor']);
    const ins = await signIn('ins@auditchg.test', PW);
    const own = await course('Ira Course', ins);
    expect((await changes('course.created')).find((r) => r.course_id === own)).toMatchObject({ actor_role: 'instructor', entity_label: expect.any(String) });
  });

  it('AC-06 lesson settings: PDF options, with the lesson title and course filled in by the writer', async () => {
    const courseId = await course('PDF Course');
    const mod = (await admin().post(`/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await admin().post(`/admin/modules/${mod.id}/lessons`, { title: 'Handbook', content_type: 'pdf' }).expect(201)).body;
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_pdf (lesson_id, storage_key, file_name, file_size_bytes, page_count) VALUES ($1, 'k', 'h.pdf', 10, 12)`,
      [lesson.id],
    );
    await admin().patch(`/admin/lessons/${lesson.id}/pdf`, { auto_complete_on_last_page: false, min_pages_read: 5 }).expect(200);
    const [row] = (await changes('lesson.settings_updated')).filter((r) => r.course_id === courseId);
    expect(row).toMatchObject({ entity_label: 'Handbook', after_value: { min_pages_read: 5 } });
    // An existing action (lesson.created) now also gets its course and title from the writer.
    expect((await changes('lesson.created')).find((r) => r.course_id === courseId)).toMatchObject({ entity_label: 'Handbook' });
  });

  it('AC-07 exports: a report export is a row with the report, rows and filters', async () => {
    await admin().post('/admin/reports/learner-progress/exports', { status: 'all' }).expect(201);
    const [row] = await changes('export.created');
    expect(row).toMatchObject({ category: 'export', actor_role: 'tenant_admin' });
    expect(row.details).toMatchObject({ report: 'learner-progress', filters: { status: 'all' } });
    expect(typeof row.details?.rows).toBe('number');
  });

  it('AC-08 our side: pause, resume and limits show in the customer log as ElevityHub', async () => {
    await signedInternal(app, 'POST', `/api/v1/internal/workspaces/${tenantId}/status`, { status: 'paused', reason: 'payment_due' }).expect(200);
    await signedInternal(app, 'POST', `/api/v1/internal/workspaces/${tenantId}/status`, { status: 'active' }).expect(200);
    await signedInternal(app, 'POST', `/api/v1/internal/workspaces/${tenantId}/limits`, { maxUsers: 40 }).expect(200);
    const status = await changes('workspace.status_changed');
    expect(status.map((r) => [r.before_value?.status, r.after_value?.status])).toEqual([
      ['active', 'paused'],
      ['paused', 'active'],
    ]);
    expect(status[0]).toMatchObject({ actor_label: 'ElevityHub', actor_role: 'elevityhub', user_id: null, details: { reason: 'payment_due' } });
    expect((await changes('workspace.limits_changed'))[0]).toMatchObject({ actor_role: 'elevityhub', after_value: { max_users: 40 } });
  });
});
