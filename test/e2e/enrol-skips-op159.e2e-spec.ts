// test/e2e/enrol-skips-op159.e2e-spec.ts
//
// OP159 (user 2026-11-28, 1a and 2a):
// 1a  Users page "Enrol in course" says already-enrolled people are skipped. It used to clear
//     their due date (it sends no due date). Now they are left exactly as they are.
// 2a  Assign learners and Users "Enrol in course" gave people whose earlier enrolment ended
//     (finished, cancelled, expired) a new enrolment from 0%. Now they are skipped and counted
//     as skipped_ended; the admin uses Re-enrol for them.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Assign skips people already enrolled or ended before (OP159)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'enrolskips';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@enrolskips.test', password: 'Admin@12345' };
  let cookie: string;
  let courseId: string;
  let n = 0;

  const http = () => request(app.getHttpServer());
  const post = (path: string, body: unknown) =>
    http().post(`/api/v1/${path}`).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body as object);
  const learner = async () => {
    n += 1;
    return (await post('users', {
      email: `l${n}@enrolskips.test`, name: `Learner ${n}`, roles: ['learner'], password: 'Learner@12345', mustChangePassword: false,
    }).expect(201)).body.id as string;
  };
  const enrolmentsOf = async (userId: string) =>
    (await ds.query(`SELECT id, status, due_date FROM "${SCHEMA}".enrolments WHERE user_id = $1 AND course_id = $2 ORDER BY enrolled_at`, [userId, courseId])) as
      Array<{ id: string; status: string; due_date: Date | null }>;
  const assign = (userIds: string[], extra: object = {}) =>
    post('admin/enrolments', { course_id: courseId, targets: { user_ids: userIds }, notify_in_app: false, ...extra }).expect(201);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Enrol Skips Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ('Skips course', 'skips-course', 'Short', $1, $1, 'published') RETURNING id`,
      [adminId],
    );
    courseId = c.id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('OP159-01 Users "Enrol in course" leaves an already-enrolled person as they are, due date included', async () => {
    const id = await learner();
    await assign([id], { due_date_mode: 'relative', due_date_value: 10 });
    const [before] = await enrolmentsOf(id);
    expect(before.due_date).not.toBeNull();

    const res = await post('users/bulk-action', { user_ids: [id], action: 'enrol', params: { course_id: courseId } }).expect(200);
    expect(res.body).toMatchObject({ succeeded: 0, skipped: 1 });
    const after = await enrolmentsOf(id);
    expect(after).toHaveLength(1);
    expect(new Date(after[0].due_date!).toISOString()).toBe(new Date(before.due_date!).toISOString());
  });

  it('OP159-02 people who finished or were cancelled are skipped, in the preview and the assign', async () => {
    const done = await learner();
    const cancelled = await learner();
    const fresh = await learner();
    await assign([done, cancelled]);
    const [d] = await enrolmentsOf(done);
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'completed', completed_at = now(), progress_percent = 100 WHERE id = $1`, [d.id]);
    const [c] = await enrolmentsOf(cancelled);
    await post(`admin/enrolments/${c.id}/cancel`, { reason: 'OP159 check' }).expect(201);

    const preview = await post('admin/enrolments/dry-run', { course_id: courseId, targets: { user_ids: [done, cancelled, fresh] } }).expect(201);
    expect(preview.body.preview).toMatchObject({ created: 1, skipped_ended: 2 });

    const res = await assign([done, cancelled, fresh]);
    expect(res.body.summary).toMatchObject({ created: 1, skipped_ended: 2 });
    expect(res.body.outcomes.filter((o: { outcome: string }) => o.outcome === 'skipped_ended')).toHaveLength(2);
    expect((await enrolmentsOf(done)).map((e) => e.status)).toEqual(['completed']);
    expect((await enrolmentsOf(cancelled)).map((e) => e.status)).toEqual(['cancelled']);

    const bulk = await post('users/bulk-action', { user_ids: [done], action: 'enrol', params: { course_id: courseId } }).expect(200);
    expect(bulk.body).toMatchObject({ succeeded: 0, skipped: 1 });
    expect(await enrolmentsOf(done)).toHaveLength(1);
  });

  it('OP159-03 the enrolment page gets the course default due days, so Re-enrol can offer "Use course default"', async () => {
    await ds.query(`UPDATE "${SCHEMA}".courses SET default_due_date_offset_days = 14 WHERE id = $1`, [courseId]);
    const id = await learner();
    await assign([id]);
    const [e] = await enrolmentsOf(id);
    const res = await http().get(`/api/v1/admin/enrolments/${e.id}`).set('Host', hostFor(SUB)).set('Cookie', cookie).expect(200);
    expect(res.body.course.default_due_date_offset_days).toBe(14);
  });

  it('DD-01 OP194 Users "Enrol in course" gives the course default due date; none when the course has no default', async () => {
    await ds.query(`UPDATE "${SCHEMA}".courses SET default_due_date_offset_days = 14 WHERE id = $1`, [courseId]);
    const withDefault = await learner();
    await post('users/bulk-action', { user_ids: [withDefault], action: 'enrol', params: { course_id: courseId } }).expect(200);
    const [e] = await enrolmentsOf(withDefault);
    expect(e.due_date).not.toBeNull();
    expect(Math.round((new Date(e.due_date!).getTime() - Date.now()) / 86_400_000)).toBe(14);

    await ds.query(`UPDATE "${SCHEMA}".courses SET default_due_date_offset_days = NULL WHERE id = $1`, [courseId]);
    const noDefault = await learner();
    await post('users/bulk-action', { user_ids: [noDefault], action: 'enrol', params: { course_id: courseId } }).expect(200);
    expect((await enrolmentsOf(noDefault))[0].due_date).toBeNull();
  });
});
