// test/e2e/certificate-requests.e2e-spec.ts
//
// LF6 (DEC-69): a certificate is never lost silently. Completing a course with no
// signatory keeps the completion, records the certificate as waiting, tells the learner
// it is being prepared and emails the admins once; adding a default signatory issues it.
// An error on our side keeps the completion too, is retried daily, and reaches the team
// (ntfy) after 3 days. A course that gives no certificate shows none. The workspace has a
// 6-letter certificate prefix (CERTWA), so these IDs are 25 characters long (column fix).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource, EntityManager } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { MailService } from '../../src/common/services/mail.service';
import { TeamAlertService } from '../../src/common/services/team-alert.service';
import { CertificatePdfService } from '../../src/modules/certificates/certificate-pdf.service';
import { CertificateRequestsService } from '../../src/modules/certificates/certificate-requests.service';
import { CertificateRetryService } from '../../src/modules/certificates/certificate-retry.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Certificates are never lost silently (LF6)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'certwait';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@certwait.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  let learnerId = '';
  let courseNo = 0;
  let mailSpy: jest.SpyInstance;
  let alertSpy: jest.SpyInstance;
  let renderSpy: jest.SpyInstance;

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

  /** A one-text-lesson course; the learner enrolled and completing it. Returns the enrolment id. */
  const completeCourse = async (courseBody: object = {}) => {
    courseNo += 1;
    const course = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Cert course ${courseNo}`, short_description: 'x' }).expect(201);
    if (Object.keys(courseBody).length) await admin.patch(`/api/v1/admin/courses/${course.body.id}`, courseBody).expect(200);
    const mod = await admin.post(`/api/v1/admin/courses/${course.body.id}/modules`, { title: 'M' }).expect(201);
    const lesson = await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Read', content_type: 'text' }).expect(201);
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [learnerId, course.body.id],
    );
    const base = `/api/v1/learner/courses/${e.id}/lessons/${lesson.body.id}`;
    await learner.get(base).expect(200);
    await learner.patch(`${base}/position`, { scrolled_to_bottom: true }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_progress SET first_accessed_at = now() - interval '1 hour' WHERE lesson_id = $1`, [lesson.body.id]); // OP182: real time to read it
    await learner.post(`${base}/complete`, {}).expect(200);
    return e.id as string;
  };
  const request_ = async (enrolmentId: string) =>
    (await ds.query(`SELECT * FROM "${SCHEMA}".certificate_requests WHERE enrolment_id = $1`, [enrolmentId]))[0];
  const enrolmentStatus = async (enrolmentId: string) =>
    (await ds.query(`SELECT status FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId]))[0].status;
  const certCount = async (enrolmentId: string) =>
    (await ds.query(`SELECT count(*)::int n FROM "${SCHEMA}".certificates WHERE enrolment_id = $1`, [enrolmentId]))[0].n;
  const learnerState = async (enrolmentId: string) =>
    (await learner.get(`/api/v1/learner/enrolments/${enrolmentId}/completion-summary`).expect(200)).body.certificate.state;
  const summary = async () => (await admin.get('/api/v1/admin/certificate-requests/summary').expect(200)).body;
  const waitingMails = () => mailSpy.mock.calls.filter(([msg]) => /certificates are waiting/.test(msg.subject));
  /** The background run started by an admin fix; waits until it has finished. */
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
      name: 'Cert Wait Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    const email = 'learner@certwait.test';
    learnerId = (await admin.post('/api/v1/users', { email, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
    learner = await signIn(email, PW);
  });

  beforeEach(() => {
    mailSpy = jest.spyOn(MailService.prototype, 'send').mockResolvedValue(true);
    alertSpy = jest.spyOn(TeamAlertService.prototype, 'send').mockResolvedValue(undefined);
    renderSpy = jest
      .spyOn(CertificatePdfService.prototype, 'generateAll')
      .mockResolvedValue({ pdfPath: 'certs/x.pdf', previewPath: 'certs/x.png', size: 1 });
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await app.close();
  });

  it('CR-01 no signatory: completion saved, certificate waiting, learner sees "being prepared", admins emailed once', async () => {
    const first = await completeCourse();
    expect(await enrolmentStatus(first)).toBe('completed');
    expect(await certCount(first)).toBe(0);
    expect(await request_(first)).toMatchObject({ status: 'waiting', reason: 'no_signatory', tries: 1 });
    expect(await learnerState(first)).toBe('preparing');
    await new Promise((r) => setTimeout(r, 200)); // the email goes in the background
    expect(waitingMails()).toHaveLength(1);
    expect(waitingMails()[0][0]).toMatchObject({ to: ADMIN.email });

    const second = await completeCourse();
    expect(await request_(second)).toMatchObject({ status: 'waiting' });
    await new Promise((r) => setTimeout(r, 200));
    expect(waitingMails()).toHaveLength(1); // once, not per certificate
    expect(await summary()).toMatchObject({ waiting: 2, failed: 0 });
  });

  it('CR-02 adding a default signatory issues every waiting certificate and resets the email marker', async () => {
    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Priya Shah', designation: 'Director', is_default: true }).expect(201);
    await settled();
    expect(await summary()).toMatchObject({ waiting: 0, failed: 0, issuing: false });
    const rows = await ds.query(`SELECT enrolment_id, status, certificate_id FROM "${SCHEMA}".certificate_requests`);
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.status).toBe('issued');
      expect(await certCount(r.enrolment_id)).toBe(1);
      expect(await learnerState(r.enrolment_id)).toBe('issued');
    }
    const notes = await ds.query(`SELECT count(*)::int n FROM "${SCHEMA}".notifications WHERE user_id = $1 AND event_key = 'certificate_issued'`, [learnerId]);
    expect(notes[0].n).toBe(2);
    const [t] = await ds.query(`SELECT certificates_waiting_notified_at FROM public.tenants WHERE schema_name = $1`, [SCHEMA]);
    expect(t.certificates_waiting_notified_at).toBeNull();
  });

  it('CR-03 an error on our side keeps the completion, shows "being prepared", and the daily run issues it', async () => {
    renderSpy.mockRejectedValueOnce(new Error('storage down'));
    const id = await completeCourse();
    expect(await enrolmentStatus(id)).toBe('completed');
    expect(await certCount(id)).toBe(0);
    expect(await request_(id)).toMatchObject({ status: 'failed', reason: 'error', last_error: 'storage down' });
    expect(await learnerState(id)).toBe('preparing');
    expect(await summary()).toMatchObject({ waiting: 0, failed: 1 });
    expect(waitingMails()).toHaveLength(0); // our side: no email to admins (3a)

    await app.get(CertificateRetryService).daily();
    expect(await request_(id)).toMatchObject({ status: 'issued', tries: 2 });
    expect(await certCount(id)).toBe(1);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('CR-04 still failing after 3 days: one ntfy alert to the team, not repeated', async () => {
    renderSpy.mockRejectedValue(new Error('render broken'));
    const id = await completeCourse();
    await ds.query(`UPDATE "${SCHEMA}".certificate_requests SET first_waiting_at = now() - interval '4 days' WHERE enrolment_id = $1`, [id]);
    await app.get(CertificateRetryService).daily();
    expect((await request_(id)).status).toBe('failed');
    const mine = () => alertSpy.mock.calls.filter(([title]) => String(title).includes(SUB));
    expect(mine()).toHaveLength(1);
    await app.get(CertificateRetryService).daily();
    expect(mine()).toHaveLength(1);
  });

  it('CR-05 a course that gives no certificate records nothing and the learner sees no certificate', async () => {
    const id = await completeCourse({ issues_certificate: false });
    expect(await enrolmentStatus(id)).toBe('completed');
    expect(await request_(id)).toBeUndefined();
    expect(await learnerState(id)).toBe('none');
  });

  it('CR-06 a database error in the admin email step still keeps the waiting record and the completion', async () => {
    // No default signatory again (as before CR-02), then the marker query breaks.
    await ds.query(`UPDATE "${SCHEMA}".certificate_templates SET default_signatory_id = NULL`);
    await ds.query(`UPDATE "${SCHEMA}".certificate_signatories SET is_default = false`);
    jest
      .spyOn(CertificateRequestsService.prototype as unknown as { noticeAdminsOnce: (m: EntityManager) => Promise<void> }, 'noticeAdminsOnce')
      .mockImplementation(async (m: EntityManager) => { await m.query(`SELECT no_such_column FROM public.tenants`); });
    const id = await completeCourse();
    expect(await enrolmentStatus(id)).toBe('completed');
    expect(await request_(id)).toMatchObject({ status: 'waiting', reason: 'no_signatory' });
    expect(await learnerState(id)).toBe('preparing');
  });

  it('CR-07 only admins can read the waiting summary', async () => {
    await learner.get('/api/v1/admin/certificate-requests/summary').expect(403);
  });
});
