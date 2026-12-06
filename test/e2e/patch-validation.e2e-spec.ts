// test/e2e/patch-validation.e2e-spec.ts
//
// OP140: the 15 PATCH routes that took inline-typed bodies now check them with a validation
// class. Bad input gets a 400 and changes nothing (before: a 500 error, or a value saved or
// quietly ignored). Each route also still takes exactly what the admin or learner app sends.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('PATCH routes check their input (OP140)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'patchcheck';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@patchcheck.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  const NOT_AN_ID = 'not-an-id';
  let learnerId = '';
  let adminId = '';
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let learner: ReturnType<typeof client>;
  const one = async (sql: string, params: unknown[] = []) => (await ds.query(sql, params))[0];

  /** A course with one lesson of the type, the learner enrolled. */
  const lessonOf = async (type: string) => {
    courseNo += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Check ${courseNo}`, short_description: 'x' }).expect(201);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: `${type} lesson`, content_type: type }).expect(201);
    const e = await one(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.body.id],
    );
    return { id: lesson.body.id as string, courseId: course.body.id as string, enrolmentId: e.id as string };
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Patch Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    adminId = (await one(`SELECT id FROM "${SCHEMA}".users LIMIT 1`)).id;
    const email = 'learner@patchcheck.test';
    learnerId = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn(email, PW);
  });

  afterAll(async () => {
    await app.close();
  });

  it('PV-01 certificate template: unknown fields and bad ids refused; the settings page body still saves', async () => {
    await admin.patch('/api/v1/admin/certificate-templates', { logo_url: 'https://elsewhere.example/logo.png' }).expect(400);
    await admin.patch('/api/v1/admin/certificate-templates', { default_signatory_id: NOT_AN_ID }).expect(400);
    await admin.patch('/api/v1/admin/certificate-templates', { title: 42 }).expect(400);
    expect((await one(`SELECT logo_url FROM "${SCHEMA}".certificate_templates`)).logo_url).toBeNull();
    const sig = (await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201)).body;
    const res = await admin
      .patch('/api/v1/admin/certificate-templates', { title: 'Award', subtitle: '', secondary_line: null, primary_color_hex: '#123456', default_signatory_id: sig.id })
      .expect(200);
    expect(res.body.title).toBe('Award');
  });

  it('PV-02 certificate signatory: a non-yes/no default and non-text names refused; the window body still saves', async () => {
    const sig = (await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Ravi Rao', designation: 'Head' }).expect(201)).body;
    await admin.patch(`/api/v1/admin/certificate-signatories/${sig.id}`, { is_default: 'yes' }).expect(400);
    await admin.patch(`/api/v1/admin/certificate-signatories/${sig.id}`, { full_name: 123 }).expect(400);
    expect((await one(`SELECT full_name, is_default FROM "${SCHEMA}".certificate_signatories WHERE id = $1`, [sig.id]))).toEqual({ full_name: 'Ravi Rao', is_default: false });
    await admin.patch(`/api/v1/admin/certificate-signatories/${sig.id}`, { full_name: 'Ravi Rao', designation: 'Head of Training', is_default: true }).expect(200);
  });

  it('PV-03 course order: not a list, or not course ids, refused; the drag-to-reorder body still saves', async () => {
    const l = await lessonOf('text');
    await admin.patch('/api/v1/admin/courses/reorder', { order: 'x' }).expect(400);
    await admin.patch('/api/v1/admin/courses/reorder', { order: [NOT_AN_ID] }).expect(400);
    await admin.patch('/api/v1/admin/courses/reorder', { order: [l.courseId] }).expect(200);
  });

  it('PV-04 video settings: a percent that is not a number refused (was a server error)', async () => {
    const l = await lessonOf('video');
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_video (lesson_id, video_provider, video_provider_ref, file_size_bytes, min_watch_percent) VALUES ($1, 'local', 'x.mp4', 1, 90)`, [l.id]);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/video`, { min_watch_percent: 'abc' }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/video`, {}).expect(400);
    expect((await one(`SELECT min_watch_percent FROM "${SCHEMA}".lesson_video WHERE lesson_id = $1`, [l.id])).min_watch_percent).toBe(90);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/video`, { min_watch_percent: 80 }).expect(200);
  });

  it('PV-05 audio settings: a percent that is not a number, or a thumbnail that is not text, refused', async () => {
    const l = await lessonOf('audio');
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_audio (lesson_id, storage_key, file_name, file_size_bytes, file_format, min_listen_percent) VALUES ($1, 'a.mp3', 'a.mp3', 1, 'mp3', 85)`,
      [l.id],
    );
    await admin.patch(`/api/v1/admin/lessons/${l.id}/audio`, { min_listen_percent: 'abc' }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/audio`, { thumbnail_url: 5 }).expect(400);
    expect((await one(`SELECT min_listen_percent FROM "${SCHEMA}".lesson_audio WHERE lesson_id = $1`, [l.id])).min_listen_percent).toBe(85);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/audio`, { min_listen_percent: 70 }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/audio`, { thumbnail_url: null }).expect(200);
  });

  it('PV-06 PDF settings: a page count that is not a number, or a non-yes/no last-page rule, refused', async () => {
    const l = await lessonOf('pdf');
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_pdf (lesson_id, storage_key, file_name, file_size_bytes, page_count) VALUES ($1, 'p.pdf', 'p.pdf', 1, 10)`, [l.id]);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/pdf`, { auto_complete_on_last_page: true, min_pages_read: 'abc' }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/pdf`, { auto_complete_on_last_page: 'yes' }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/pdf`, { auto_complete_on_last_page: false, min_pages_read: 4 }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/pdf`, { auto_complete_on_last_page: true, min_pages_read: null }).expect(200);
  });

  it('PV-07 gallery: a minimum that is not a number, or an order of non-ids, refused; reorder and caption bodies still save', async () => {
    const l = await lessonOf('image_gallery');
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_image_gallery (lesson_id, image_count) VALUES ($1, 1)`, [l.id]);
    const img = await one(
      `INSERT INTO "${SCHEMA}".lesson_gallery_images (lesson_id, storage_key, file_name, file_size_bytes, sort_order) VALUES ($1, 'i.png', 'i.png', 1, 0) RETURNING id`,
      [l.id],
    );
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery`, { min_images_viewed: 'abc' }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery`, { order: [5] }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery/${img.id}`, { caption: 5 }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery`, { order: [img.id] }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery`, { min_images_viewed: null }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery/${img.id}`, { caption: 'Front view' }).expect(200);
    await admin.patch(`/api/v1/admin/lessons/${l.id}/gallery/${img.id}`, { caption: null }).expect(200);
  });

  it('PV-08 due dates: an unknown mode no longer clears the date, bad values and ids are refused; the window bodies still save', async () => {
    const l = await lessonOf('text');
    const due = '2030-01-15T00:00:00.000Z';
    await admin.patch(`/api/v1/admin/enrolments/${l.enrolmentId}/due-date`, { due_date_mode: 'absolute', due_date_value: due }).expect(200);
    await admin.patch(`/api/v1/admin/enrolments/${l.enrolmentId}/due-date`, { due_date_mode: 'later' }).expect(400);
    await admin.patch(`/api/v1/admin/enrolments/${l.enrolmentId}/due-date`, { due_date_mode: 'absolute', due_date_value: 'soon' }).expect(400);
    await admin.patch(`/api/v1/admin/enrolments/${l.enrolmentId}/due-date`, { due_date_mode: 'relative', due_date_value: 'ten' }).expect(400);
    await admin.patch('/api/v1/admin/enrolments/bulk-due-date', { enrolment_ids: [NOT_AN_ID], due_date_mode: 'none' }).expect(400);
    expect(new Date((await one(`SELECT due_date FROM "${SCHEMA}".enrolments WHERE id = $1`, [l.enrolmentId])).due_date).toISOString()).toBe(due);
    await admin.patch('/api/v1/admin/enrolments/bulk-due-date', { enrolment_ids: [l.enrolmentId], due_date_mode: 'relative', due_date_value: 14 }).expect(200);
    await admin.patch(`/api/v1/admin/enrolments/${l.enrolmentId}/due-date`, { due_date_mode: 'none' }).expect(200);
    expect((await one(`SELECT due_date FROM "${SCHEMA}".enrolments WHERE id = $1`, [l.enrolmentId])).due_date).toBeNull();
  });

  it('PV-09 learner position: values of the wrong kind refused; every body the lesson viewers send still saves', async () => {
    const l = await lessonOf('text');
    const save = (body: object) => learner.patch(`/api/v1/learner/courses/${l.enrolmentId}/lessons/${l.id}/position`, body);
    await learner.get(`/api/v1/learner/courses/${l.enrolmentId}/lessons/${l.id}`).expect(200);
    await save({ scrolled_to_bottom: 'yes', time_spent_delta_seconds: 5 }).expect(400);
    await save({ position_seconds: 'abc', time_spent_delta_seconds: 5 }).expect(400);
    await save({ time_spent_delta_seconds: 5, extra: 1 }).expect(400);
    expect((await one(`SELECT text_scrolled_to_bottom FROM "${SCHEMA}".lesson_progress WHERE lesson_id = $1`, [l.id])).text_scrolled_to_bottom).toBe(false);
    // The shapes from the learner app's viewers (video and audio, PDF, gallery, YouTube, text, external link).
    // A NaN position reaches the server as null, so null is allowed.
    for (const body of [
      { position_seconds: 12, max_seen_seconds: 12, played_seconds: 4.5, time_spent_delta_seconds: 5 },
      { position_seconds: null, max_seen_seconds: 0, played_seconds: 0, time_spent_delta_seconds: 5 },
      { last_page: 2, max_page_reached: 3, time_spent_delta_seconds: 3 },
      { position: 1, max_seen: 1, time_spent_delta_seconds: 3 },
      { max_percent: 40, time_spent_delta_seconds: 2 },
      { scrolled_to_bottom: true, time_spent_delta_seconds: 5 },
      { link_opened_at: new Date().toISOString(), link_confirmed: true, time_spent_delta_seconds: 1 },
    ]) {
      await save(body).expect(200);
    }
  });

  it('PV-10 quiz answers and flags: bad ids or shapes refused (were server errors); the quiz page bodies still save', async () => {
    const c = await one(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status) VALUES ('Quiz course', 'quiz-course-pv', 'Short', $1, $1, 'published') RETURNING id`,
      [adminId],
    );
    const q = await one(`INSERT INTO "${SCHEMA}".quizzes (course_id, title, created_by) VALUES ($1, 'Quiz', $2) RETURNING id`, [c.id, adminId]);
    const qq = await one(`INSERT INTO "${SCHEMA}".quiz_questions (quiz_id, question_type, question_text) VALUES ($1, 'single_choice', 'Pick one') RETURNING id`, [q.id]);
    const opt = await one(`INSERT INTO "${SCHEMA}".quiz_question_options (question_id, option_text, is_correct, sort_order) VALUES ($1, 'Right', true, 0) RETURNING id`, [qq.id]);
    await ds.query(`INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active')`, [learnerId, c.id]);
    const attemptId = (await learner.post(`/api/v1/learner/quizzes/${q.id}/attempts`).expect(201)).body.attempt.id;
    const base = `/api/v1/learner/attempts/${attemptId}`;

    await learner.patch(`${base}/answers`, { answers: {} }).expect(400);
    await learner.patch(`${base}/answers`, { answers: [{ question_id: qq.id, selected_option_ids: [NOT_AN_ID] }] }).expect(400);
    await learner.patch(`${base}/flag`, { question_id: NOT_AN_ID, flagged: true }).expect(400);
    await learner.patch(`${base}/flag`, { question_id: qq.id, flagged: 'yes' }).expect(400);
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".quiz_attempt_flags WHERE attempt_id = $1`, [attemptId])).toHaveLength(0);

    await learner.patch(`${base}/answers`, { answers: [{ question_id: qq.id, selected_option_ids: [opt.id] }] }).expect(204);
    const flagged = await learner.patch(`${base}/flag`, { question_id: qq.id, flagged: true }).expect(200);
    expect(flagged.body.flagged_question_ids).toEqual([qq.id]);
  });

  it('PV-11 notice setting: a non-yes/no value no longer switches the notice off', async () => {
    await admin.patch('/api/v1/admin/notification-settings/course_completed', { in_app_enabled: true }).expect(200);
    await admin.patch('/api/v1/admin/notification-settings/course_completed', { in_app_enabled: 'yes' }).expect(400);
    await admin.patch('/api/v1/admin/notification-settings/course_completed', {}).expect(400);
    expect((await one(`SELECT in_app_enabled FROM "${SCHEMA}".tenant_notification_settings WHERE event_key = 'course_completed'`)).in_app_enabled).toBe(true);
    await admin.patch('/api/v1/admin/notification-settings/course_completed', { in_app_enabled: false }).expect(200);
  });

  it('PV-12 workspace settings: values of the wrong kind and unknown fields refused; the settings page bodies still save', async () => {
    await admin.patch('/api/v1/admin/tenant-settings', { require_admin_2fa: 'yes' }).expect(400);
    await admin.patch('/api/v1/admin/tenant-settings', { logo_storage_key: 'x' }).expect(400);
    await admin.patch('/api/v1/admin/tenant-settings', { bunny_video_delete_after_days: 'abc' }).expect(400);
    await admin.patch('/api/v1/admin/tenant-settings', { require_admin_2fa: false }).expect(200);
    await admin.patch('/api/v1/admin/tenant-settings', { allow_lesson_delete_with_progress: true }).expect(200);
    const res = await admin.patch('/api/v1/admin/tenant-settings', { bunny_video_delete_after_days: 30 }).expect(200);
    expect(res.body.bunny_video_delete_after_days).toBe(30);
  });

  it('PV-13 lesson Completion switch (OP164 to OP167): the removed Completion mode and a non-yes/no switch refused; a quiz has no switch', async () => {
    const l = await lessonOf('text');
    await admin.patch(`/api/v1/admin/lessons/${l.id}`, { completion_criteria: 'quiz_passed' }).expect(400);
    await admin.patch(`/api/v1/admin/lessons/${l.id}`, { complete_on_open: 'yes' }).expect(400);
    expect((await one(`SELECT complete_on_open FROM "${SCHEMA}".lessons WHERE id = $1`, [l.id])).complete_on_open).toBe(false);
    const res = await admin.patch(`/api/v1/admin/lessons/${l.id}`, { complete_on_open: true }).expect(200);
    expect(res.body.complete_on_open).toBe(true);
    expect(res.body).not.toHaveProperty('completion_criteria');
    const quiz = await lessonOf('quiz');
    await admin.patch(`/api/v1/admin/lessons/${quiz.id}`, { complete_on_open: true }).expect(422);
  });
});
