// test/e2e/course-fields-op185.e2e-spec.ts
//
// OP185 (batch 6, user 2026-12-05: drop the columns now): five course fields that nothing uses
// any more are removed from the API and the database: certificate_trigger (OP175: the Settings
// switch is issues_certificate), course_start_date and course_cadence_days (removed drip
// options), completion_quiz_id and certificate_quiz_id (OP155: no course or certificate quiz),
// with their two quiz links. These tests prove the removal breaks nothing else: a new workspace
// is built without them, migrations run again safely, and a whole course works end to end.
// OP178: Validity period is at least 1 day (0 was taken and meant "never expires").
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { CertificatePdfService } from '../../src/modules/certificates/certificate-pdf.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const GONE = ['certificate_trigger', 'course_start_date', 'course_cadence_days', 'completion_quiz_id', 'certificate_quiz_id'];
const DAY = 86_400_000;

describe('Unused course fields removed (OP185) and Validity at least 1 day (OP178)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'coursefields';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@coursefields.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  const newCourse = async (title: string) =>
    (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'Short' }).expect(201)).body;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    jest.spyOn(CertificatePdfService.prototype, 'generateAll').mockResolvedValue({ pdfPath: 'certs/x.pdf', previewPath: 'certs/x.png', size: 1 });
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Course Fields Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('MG-01 a new workspace has none of the five columns or their quiz links, and running the migrations again is safe', async () => {
    const cols = async () =>
      (await ds.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'courses' AND column_name = ANY($2)`,
        [SCHEMA, GONE],
      )).map((r: { column_name: string }) => r.column_name);
    const links = async () =>
      (await ds.query(
        `SELECT conname FROM pg_constraint WHERE conrelid = $1::regclass AND conname IN ('fk_courses_completion_quiz', 'fk_courses_certificate_quiz')`,
        [`"${SCHEMA}".courses`],
      )).length;
    expect(await cols()).toEqual([]);
    expect(await links()).toBe(0);
    await applyTenantMigrations(ds, SCHEMA);
    await applyTenantMigrations(ds, SCHEMA);
    expect(await cols()).toEqual([]);
  });

  it('CT-02 each removed field is refused, and the course reply no longer has any of them', async () => {
    const course = await newCourse('Old fields');
    const bodies: Record<string, unknown>[] = [
      { certificate_trigger: 'on_completion' },
      { course_start_date: '2027-01-01T00:00:00.000Z' },
      { course_cadence_days: 7 },
      { completion_quiz_id: '00000000-0000-4000-8000-000000000000' },
      { certificate_quiz_id: '00000000-0000-4000-8000-000000000000' },
    ];
    for (const b of bodies) await admin.patch(`/api/v1/admin/courses/${course.id}`, b).expect(400);
    const back = (await admin.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body;
    for (const k of GONE) expect(back).not.toHaveProperty(k);
    for (const k of GONE) expect(course).not.toHaveProperty(k);
  });

  it('E-06 OP178 Validity 0 is refused with the agreed message; 1 and empty are saved', async () => {
    const course = await newCourse('Validity floor');
    const res = await admin.patch(`/api/v1/admin/courses/${course.id}`, { validity_period_days: 0 }).expect(400);
    expect(JSON.stringify(res.body)).toContain('Validity period must be at least 1 day. Leave it empty if a completion should never expire.');
    expect((await admin.patch(`/api/v1/admin/courses/${course.id}`, { validity_period_days: 1 }).expect(200)).body.validity_period_days).toBe(1);
    expect((await admin.patch(`/api/v1/admin/courses/${course.id}`, { validity_period_days: null }).expect(200)).body.validity_period_days).toBeNull();
  });

  it('MG-02 a whole course works on the cleaned table: settings, publish, enrol, learn, complete, certificate, lists, quiz delete', async () => {
    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Asha Rao', designation: 'Head', is_default: true }).expect(201);
    const course = await newCourse('Whole course');
    // Every remaining Settings field saves and reads back.
    const settings = {
      estimated_duration_minutes: 45, default_due_date_offset_days: 14, validity_period_days: 30,
      re_enrolment_policy: 'notify_only', closed_access: 'all', drip_mode: 'sequential_lesson',
      issues_certificate: true, certificate_template_override_title: 'Course Certificate',
      cover_image_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
    };
    const saved = (await admin.patch(`/api/v1/admin/courses/${course.id}`, settings).expect(200)).body;
    expect(saved).toMatchObject({
      estimated_duration_minutes: 45, default_due_date_offset_days: 14, validity_period_days: 30,
      re_enrolment_policy: 'notify_only', closed_access: 'all', drip_mode: 'sequential_lesson',
      issues_certificate: true, certificate_template_override_title: 'Course Certificate',
    });
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const text = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    await admin.patch(`/api/v1/admin/lessons/${text.id}/text`, { content_html: '<p>Read me.</p>' }).expect(200);

    const published = await admin.post(`/api/v1/admin/courses/${course.id}/publish`);
    if (![200, 201].includes(published.status)) throw new Error(`publish: ${published.status} ${JSON.stringify(published.body)}`);

    const email = 'learner@coursefields.test';
    const learnerId = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    await admin.post('/api/v1/admin/enrolments', { course_id: course.id, targets: { user_ids: [learnerId] }, due_date_mode: 'course_default' })
      .expect((r) => { if (r.status >= 300) throw new Error(`assign: ${r.status} ${JSON.stringify(r.body)}`); });
    const [enr] = await ds.query(`SELECT id, due_date, enrolled_at FROM "${SCHEMA}".enrolments WHERE user_id = $1 AND course_id = $2`, [learnerId, course.id]);
    expect(Math.round((new Date(enr.due_date).getTime() - new Date(enr.enrolled_at).getTime()) / DAY)).toBe(14);

    const learner = await signIn(email, PW);
    await learner.get('/api/v1/learner/home').expect(200);
    await learner.get('/api/v1/learner/my-courses?page_size=100').expect(200);
    await learner.get(`/api/v1/learner/courses/${enr.id}`).expect(200);
    const base = `/api/v1/learner/courses/${enr.id}/lessons/${text.id}`;
    await learner.get(base).expect(200);
    await learner.patch(`${base}/position`, { scrolled_to_bottom: true }).expect(200);
    const done = (await learner.post(`${base}/complete`, {}).expect(200)).body;
    expect(done.course_completed).toBe(true);

    const [after] = await ds.query(`SELECT status, completed_at, expires_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [enr.id]);
    expect(after.status).toBe('completed');
    const [cert] = await ds.query(`SELECT expires_at FROM "${SCHEMA}".certificates WHERE enrolment_id = $1`, [enr.id]);
    expect(new Date(cert.expires_at).getTime()).toBe(new Date(after.expires_at).getTime());
    await learner.get('/api/v1/learner/certificates').expect(200);
    await learner.get('/api/v1/learner/nav').expect(200).expect((r) => expect(r.body.show_certificates).toBe(true));

    // Admin lists and detail load.
    await admin.get('/api/v1/admin/courses').expect(200);
    await admin.get(`/api/v1/admin/courses/${course.id}`).expect(200);
    await admin.get(`/api/v1/admin/courses/${course.id}/tree`).expect(200);
    await admin.get(`/api/v1/admin/courses/${course.id}/enrolments`).expect(200);

    // Deleting a quiz lesson works without the old quiz links (own draft course: see OP220).
    const draft = await newCourse('Quiz delete');
    const dmod = (await admin.post(`/api/v1/admin/courses/${draft.id}/modules`, { title: 'M' }).expect(201)).body;
    const quiz = (await admin.post(`/api/v1/admin/modules/${dmod.id}/lessons`, { title: 'Check', content_type: 'quiz' }).expect(201)).body;
    await admin.delete(`/api/v1/admin/lessons/${quiz.id}`).expect(204);
  });
});
