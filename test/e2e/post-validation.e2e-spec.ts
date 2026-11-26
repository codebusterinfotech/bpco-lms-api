// test/e2e/post-validation.e2e-spec.ts
//
// OP140 part 3: the POST routes that took inline-typed or Record bodies now check them with a
// validation class, like the PATCH routes (patch-validation.e2e-spec.ts). Bad input gets a 400
// and changes nothing (before: a 500, or a value saved or quietly read as something else).
// Each route also still takes exactly what the admin app sends.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('POST routes check their input (OP140 part 3)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'postcheck';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@postcheck.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  const NOT_AN_ID = 'not-an-id';
  let learnerId = '';
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: unknown = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body as object),
  });
  const signIn = async (email: string, password: string) =>
    client(adminCookie = cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let adminCookie = '';
  const one = async (sql: string, params: unknown[] = []) => (await ds.query(sql, params))[0];
  const ok = (res: request.Response) => expect([200, 201, 202]).toContain(res.status);

  /** A published course (so it can be assigned). */
  const course = async () => {
    courseNo += 1;
    const c = await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title: `Post ${courseNo}`, short_description: 'x' }).expect(201);
    await ds.query(`UPDATE "${SCHEMA}".courses SET status = 'published' WHERE id = $1`, [c.body.id]);
    return c.body.id as string;
  };
  const enrolment = async (courseId: string, status = 'active') =>
    (await one(`INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', $3) RETURNING id`, [learnerId, courseId, status])).id as string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Post Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    learnerId = (await admin.post('/api/v1/users', { email: 'learner@postcheck.test', name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('PO-01 new signatory: a non-yes/no default or non-text names refused; the signatory window body still saves', async () => {
    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Asha Rao', designation: 'Head', is_default: 'yes' }).expect(400);
    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 123, designation: 'Head' }).expect(400);
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".certificate_signatories`)).toHaveLength(0);
    await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Asha Rao', designation: 'Head', is_default: true }).expect(201);
  });

  it('PO-02 re-issue and revoke: a missing, non-text or too long reason refused; the action window bodies still work', async () => {
    const courseId = await course();
    const e = await enrolment(courseId, 'completed');
    const cert = await one(
      `INSERT INTO "${SCHEMA}".certificates (certificate_id, certificate_id_text, enrolment_id, user_id, course_id, certificate_type,
         learner_name_snapshot, course_title_snapshot, tenant_name_snapshot)
       VALUES ('ELV-POST-TEST-0001', 'ELV-POST-TEST-0001', $1, $2, $3, 'completion', 'Learner', 'Course', 'Post Corp') RETURNING id`,
      [e, learnerId, courseId],
    );
    const base = `/api/v1/admin/certificates/${cert.id}`;
    // Re-issue needs a default signatory on the template.
    const sig = (await admin.post('/api/v1/admin/certificate-signatories', { full_name: 'Ravi Shah', designation: 'Director' }).expect(201)).body;
    await http().patch('/api/v1/admin/certificate-templates').set('Host', hostFor(SUB)).set('Cookie', adminCookie).send({ default_signatory_id: sig.id }).expect(200);
    await admin.post(`${base}/reissue`, { reason: 42 }).expect(400);
    await admin.post(`${base}/reissue`, { reason: 'Name fixed', notify_learner: 'yes' }).expect(400);
    await admin.post(`${base}/reissue`, { reason: 'x'.repeat(501) }).expect(400);
    await admin.post(`${base}/revoke`, {}).expect(400);
    await admin.post(`${base}/revoke`, { reason: 'x'.repeat(2001) }).expect(400);
    expect((await one(`SELECT reissue_count, is_revoked FROM "${SCHEMA}".certificates WHERE id = $1`, [cert.id]))).toEqual({ reissue_count: 0, is_revoked: false });
    ok(await admin.post(`${base}/reissue`, { reason: 'Name fixed', notify_learner: false }));
    ok(await admin.post(`${base}/revoke`, { reason: 'Issued in error' }));
  });

  it('PO-03 certificate issuance export: filters that are not a list of filters, or a bad course id, refused; the report body still queues', async () => {
    await admin.post('/api/v1/admin/reports/certificate-issuance/exports', { filters: 'all' }).expect(400);
    await admin.post('/api/v1/admin/reports/certificate-issuance/exports', { filters: { course_id: NOT_AN_ID } }).expect(400);
    await admin.post('/api/v1/admin/reports/certificate-issuance/exports', { filters: { owner: 'x' } }).expect(400);
    const day = new Date().toISOString().slice(0, 10);
    await admin
      .post('/api/v1/admin/reports/certificate-issuance/exports', { filters: { page: 1, page_size: 25, sort: 'issued_at:desc', date_from: day, date_to: day, status: 'active', search: 'a' } })
      .expect(202);
  });

  it('PO-04 video upload ticket and finalize: values of the wrong kind and unknown fields refused', async () => {
    const courseId = await course();
    const mod = await admin.post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201);
    const lesson = (await admin.post(`/api/v1/admin/modules/${mod.body.id}/lessons`, { title: 'Video', content_type: 'video' }).expect(201)).body.id;
    await admin.post(`/api/v1/admin/lessons/${lesson}/video/tus-ticket`, { size_bytes: 1000, content_type: 'video/mp4', title: 'x' }).expect(400);
    await admin.post(`/api/v1/admin/lessons/${lesson}/video/tus-ticket`, { size_bytes: 1000, content_type: 5 }).expect(400);
    await admin.post(`/api/v1/admin/lessons/${lesson}/video/finalize`, { video_id: { id: 1 }, size_bytes: 1000 }).expect(400);
    await admin.post(`/api/v1/admin/lessons/${lesson}/video/finalize`, { video_id: NOT_AN_ID, size_bytes: 1000 }).expect(400);
  });

  it('PO-05 assign and preview: an admin cannot mark a course as manager-assigned, and bad modes or yes/no values are refused', async () => {
    const courseId = await course();
    const targets = { user_ids: [learnerId] };
    await admin.post('/api/v1/admin/enrolments', { course_id: courseId, targets, due_date_mode: 'none', source_type_override: 'manager' }).expect(400);
    await admin.post('/api/v1/admin/enrolments', { course_id: courseId, targets, due_date_mode: 'later' }).expect(400);
    await admin.post('/api/v1/admin/enrolments/dry-run', { course_id: courseId, targets, due_date_mode: 'none', notify_in_app: 'no' }).expect(400);
    await admin.post('/api/v1/admin/enrolments/dry-run', { course_id: courseId, targets: { user_ids: [learnerId], everyone: true } }).expect(400);
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".enrolments WHERE course_id = $1`, [courseId])).toHaveLength(0);
    // The assign window's body: user, cohort and department lists, a due date mode and value.
    const payload = { course_id: courseId, targets: { user_ids: [learnerId], cohort_ids: [], department_ids: [] }, due_date_mode: 'relative', due_date_value: 14 };
    ok(await admin.post('/api/v1/admin/enrolments/dry-run', payload));
    ok(await admin.post('/api/v1/admin/enrolments', payload));
    const row = await one(`SELECT source_type, due_date FROM "${SCHEMA}".enrolments WHERE course_id = $1`, [courseId]);
    expect(row.source_type).toBe('individual');
    expect(row.due_date).not.toBeNull();
  });

  it('PO-06 cancel and re-enrol: a non-text reason or a non-yes/no keep-progress refused; the window bodies still work', async () => {
    const courseId = await course();
    const e = await enrolment(courseId);
    await admin.post(`/api/v1/admin/enrolments/${e}/cancel`, { reason: 5 }).expect(400);
    expect((await one(`SELECT status FROM "${SCHEMA}".enrolments WHERE id = $1`, [e])).status).toBe('active');
    ok(await admin.post(`/api/v1/admin/enrolments/${e}/cancel`, { reason: 'Left the team' }));
    await admin.post(`/api/v1/admin/enrolments/${e}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: 'yes' }).expect(400);
    await admin.post(`/api/v1/admin/enrolments/${e}/re-enrol`, { due_date_mode: 'absolute', due_date_value: 'soon', preserve_prior_progress: false }).expect(400);
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".enrolments WHERE course_id = $1 AND status = 'active'`, [courseId])).toHaveLength(0);
    ok(await admin.post(`/api/v1/admin/enrolments/${e}/re-enrol`, { due_date_mode: 'none', preserve_prior_progress: false }));
  });

  it('PO-07 user bulk action: ids that are not ids, unknown actions and bad params refused (was a server error)', async () => {
    await admin.post('/api/v1/users/bulk-action', { user_ids: [NOT_AN_ID], action: 'activate', params: {} }).expect(400);
    await admin.post('/api/v1/users/bulk-action', { user_ids: [learnerId], action: 'delete', params: {} }).expect(400);
    await admin.post('/api/v1/users/bulk-action', { user_ids: [learnerId], action: 'transfer_department', params: { department_id: NOT_AN_ID } }).expect(400);
    await admin.post('/api/v1/users/bulk-action', { user_ids: [learnerId], action: 'activate', params: { role: 'tenant_admin' } }).expect(400);
    await admin.post('/api/v1/users/bulk-action', { user_ids: [learnerId], action: 'activate', params: {} }).expect(200);
  });

  it('PO-08 manager enrol wizard: bad yes/no values and unknown modes refused; the wizard body still previews and enrols', async () => {
    const courseId = await course();
    await admin.post('/api/v1/admin/enrol/team/dry-run', { course_id: courseId, user_ids: [learnerId], due_date_mode: 'later' }).expect(400);
    await admin.post('/api/v1/admin/enrol/team/dry-run', { course_id: courseId, user_ids: [learnerId], due_date_mode: 'none', notify_in_app: 'no' }).expect(400);
    await admin.post('/api/v1/admin/enrol/team', { course_id: courseId, user_ids: [learnerId], due_date_mode: 'none', notify_in_app: 'no' }).expect(400);
    expect(await ds.query(`SELECT 1 FROM "${SCHEMA}".enrolments WHERE course_id = $1`, [courseId])).toHaveLength(0);
    const body = { course_id: courseId, user_ids: [learnerId], due_date_mode: 'absolute', due_date_value: '2030-03-01', notify_in_app: false };
    ok(await admin.post('/api/v1/admin/enrol/team/dry-run', body));
    ok(await admin.post('/api/v1/admin/enrol/team', body));
    expect((await one(`SELECT source_type FROM "${SCHEMA}".enrolments WHERE course_id = $1`, [courseId])).source_type).toBe('manager');
  });
});
