// test/e2e/certificates-on-later-op197.e2e-spec.ts
//
// OP197 (batch 6, user 2026-12-05: 1a + confirm first): turning a course's certificate on after
// some learners already completed asks first; on confirm, every completed learner (not expired,
// not cancelled) with no certificate gets one through the retry job. Without the confirm the
// API refuses, so no screen can skip it.
// OP178: a certificate ends on the same day as the training: the enrolment's expires_at, set at
// completion, even when the certificate was issued later or Validity changed in between.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { CertificatePdfService } from '../../src/modules/certificates/certificate-pdf.service';
import { CertificateRetryService } from '../../src/modules/certificates/certificate-retry.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Certificates turned on later, and certificate expiry (OP197, OP178)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'certlater';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@certlater.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let userNo = 0;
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

  const newLearner = async () => {
    userNo += 1;
    const email = `l${userNo}@certlater.test`;
    const id = (await admin.post('/api/v1/users', { email, name: `Learner ${userNo}`, roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id as string;
    return { id, email };
  };
  /** A course with one text lesson; the switch set as asked. */
  const newCourse = async (body: object = {}) => {
    courseNo += 1;
    const course = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Later ${courseNo}`, short_description: 'x' }).expect(201)).body;
    if (Object.keys(body).length) await admin.patch(`/api/v1/admin/courses/${course.id}`, body).expect(200);
    const mod = (await admin.post(`/api/v1/admin/courses/${course.id}/modules`, { title: 'M' }).expect(201)).body;
    const lesson = (await admin.post(`/api/v1/admin/modules/${mod.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201)).body;
    return { id: course.id as string, lessonId: lesson.id as string };
  };
  /** An enrolment written straight in the given state (completed ones get completed_at, and expires_at when given). */
  const enrolAs = async (userId: string, courseId: string, status: string, expiresIn: string | null = null) => {
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, total_required_lessons, lessons_completed_count, progress_percent, completed_at, expires_at)
       VALUES ($1, $2, 'individual', $3, 1, ${status === 'active' ? 0 : 1}, ${status === 'active' ? 0 : 100},
               ${status === 'active' ? 'NULL' : `now() - interval '3 days'`}, ${expiresIn ? `now() + interval '${expiresIn}'` : 'NULL'})
       RETURNING id`,
      [userId, courseId, status],
    );
    return e.id as string;
  };
  const cert = async (enrolmentId: string) =>
    (await ds.query(`SELECT expires_at FROM "${SCHEMA}".certificates WHERE enrolment_id = $1`, [enrolmentId]));
  const expiresOf = async (enrolmentId: string) =>
    (await ds.query(`SELECT expires_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId]))[0].expires_at;
  const settled = async () => {
    for (let i = 0; i < 50; i++) {
      if (!app.get(CertificateRetryService).isRunning(SCHEMA)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('certificate retry did not finish');
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Cert Later Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  beforeEach(() => {
    jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    jest.spyOn(CertificatePdfService.prototype, 'generateAll').mockResolvedValue({ pdfPath: 'certs/x.pdf', previewPath: 'certs/x.png', size: 1 });
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await app.close();
  });

  it('E-05 OP178 a certificate issued days after completion ends with the training, even after Validity changed', async () => {
    // No signatory yet: the completion is saved and the certificate waits.
    const course = await newCourse({ validity_period_days: 30 });
    const l = await newLearner();
    const enr = await enrolAs(l.id, course.id, 'active');
    const learner = await signIn(l.email, PW);
    const base = `/api/v1/learner/courses/${enr}/lessons/${course.lessonId}`;
    await learner.get(base).expect(200);
    await learner.patch(`${base}/position`, { scrolled_to_bottom: true }).expect(200);
    await learner.post(`${base}/complete`, {}).expect(200);
    expect(await cert(enr)).toHaveLength(0);
    // Five days pass, and the admin changes Validity meanwhile.
    await ds.query(
      `UPDATE "${SCHEMA}".enrolments SET completed_at = completed_at - interval '5 days', expires_at = expires_at - interval '5 days' WHERE id = $1`,
      [enr],
    );
    await admin.patch(`/api/v1/admin/courses/${course.id}`, { validity_period_days: 60 }).expect(200);
    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201);
    await settled();
    const [c] = await cert(enr);
    expect(c).toBeDefined();
    expect(new Date(c.expires_at).getTime()).toBe(new Date(await expiresOf(enr)).getTime());
  });

  it('CR-08 OP197 confirmed switch-on: completed learners without a certificate get one; expired, cancelled, active and already-issued do not', async () => {
    const course = await newCourse({ issues_certificate: false, validity_period_days: 90 });
    const a = await enrolAs((await newLearner()).id, course.id, 'completed', '87 days');
    const b = await enrolAs((await newLearner()).id, course.id, 'completed', null);
    const expired = await enrolAs((await newLearner()).id, course.id, 'expired', '-1 day');
    const lapsed = await enrolAs((await newLearner()).id, course.id, 'completed', '-1 hour'); // past its end, job not run yet
    const cancelled = await enrolAs((await newLearner()).id, course.id, 'cancelled');
    const active = await enrolAs((await newLearner()).id, course.id, 'active');

    const before = (await admin.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body;
    expect(before.completed_without_certificate_count).toBe(2);

    await admin.patch(`/api/v1/admin/courses/${course.id}`, { issues_certificate: true, issue_to_completed: true }).expect(200);
    await settled();
    for (const e of [a, b]) {
      const [c] = await cert(e);
      expect(c).toBeDefined();
      const exp = await expiresOf(e);
      if (exp === null) expect(c.expires_at).toBeNull();
      else expect(new Date(c.expires_at).getTime()).toBe(new Date(exp).getTime());
    }
    for (const e of [expired, lapsed, cancelled, active]) expect(await cert(e)).toHaveLength(0);
    const notes = await ds.query(
      `SELECT count(*)::int n FROM "${SCHEMA}".notifications WHERE event_key = 'certificate_issued' AND metadata->>'course_id' = $1`,
      [course.id],
    );
    expect(notes[0].n).toBe(2);

    // Running again never gives a second certificate.
    await app.get(CertificateRetryService).daily();
    for (const e of [a, b]) expect(await cert(e)).toHaveLength(1);
    expect((await admin.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.completed_without_certificate_count).toBe(0);
  });

  it('CR-09 OP197 switch-on without the confirm is refused while learners would get certificates; allowed when nobody would', async () => {
    const course = await newCourse({ issues_certificate: false });
    await enrolAs((await newLearner()).id, course.id, 'completed');
    const res = await admin.patch(`/api/v1/admin/courses/${course.id}`, { issues_certificate: true }).expect(409);
    expect(JSON.stringify(res.body)).toContain('certificates_need_confirm');
    expect((await admin.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.issues_certificate).toBe(false);

    const empty = await newCourse({ issues_certificate: false });
    await enrolAs((await newLearner()).id, empty.id, 'active');
    expect((await admin.get(`/api/v1/admin/courses/${empty.id}`).expect(200)).body.completed_without_certificate_count).toBe(0);
    await admin.patch(`/api/v1/admin/courses/${empty.id}`, { issues_certificate: true }).expect(200);
  });

  it('CR-10 OP197 with certificates off for the workspace, nobody is counted and the switch turns on without a confirm', async () => {
    const course = await newCourse({ issues_certificate: false });
    await enrolAs((await newLearner()).id, course.id, 'completed');
    await ds.query(`UPDATE public.tenants SET certificates_enabled = false WHERE schema_name = $1`, [SCHEMA]);
    try {
      expect((await admin.get(`/api/v1/admin/courses/${course.id}`).expect(200)).body.completed_without_certificate_count).toBe(0);
      await admin.patch(`/api/v1/admin/courses/${course.id}`, { issues_certificate: true }).expect(200);
    } finally {
      await ds.query(`UPDATE public.tenants SET certificates_enabled = true WHERE schema_name = $1`, [SCHEMA]);
    }
  });
});
