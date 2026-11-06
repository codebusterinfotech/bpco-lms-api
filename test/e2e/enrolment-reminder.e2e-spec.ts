// test/e2e/enrolment-reminder.e2e-spec.ts
//
// LF17 (user 2026-11-06, 1a + 2a): "Send reminder" on an enrolment really sends the learner an
// in-app notice, at most once per enrolment per 24 hours (saved on the enrolment). The notice
// type "Course reminder" can be switched off in Notification settings; then nothing is sent.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Send reminder on an enrolment (LF17)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'enrolremind';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@enrolremind.test', password: 'Admin@12345' };
  let adminId: string;
  let courseId: string;
  let personNo = 0;

  const http = () => request(app.getHttpServer());
  const signIn = async (email: string, password: string) =>
    cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send({}),
    patch: (url: string, body: object) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const remind = (cookie: string, enrolmentId: string) => as(cookie).post(`/api/v1/admin/enrolments/${enrolmentId}/remind`);

  /** A workspace person with one role, able to sign in. */
  const person = async (role: string, email = `p${++personNo}@enrolremind.test`, password = 'Person@12345') => {
    const { identity } = await app.get(IdentityService).findOrCreate(ds.manager, email, await bcrypt.hash(password, 10));
    const [t] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]);
    const [u] = await ds.query(
      `INSERT INTO "${SCHEMA}".users (email_hash, email_enc, name, status, identity_id) VALUES ($1, $2, 'P', 'active', $3) RETURNING id`,
      [emailHash(email), encryptEmail(email), identity.id],
    );
    await ds.query(`INSERT INTO "${SCHEMA}".user_roles (user_id, role) VALUES ($1, $2)`, [u.id, role]);
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id) VALUES ($1, $2, $3, $4, 'active', $5)`,
      [emailHash(email), encryptEmail(email), t.id, u.id, identity.id],
    );
    return u.id as string;
  };
  /** An enrolment of a new learner in the course. */
  const enrol = async (s: { status?: string; due?: string; progress?: number } = {}) => {
    const userId = await person('learner');
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, due_date, progress_percent)
       VALUES ($1, $2, 'individual', $3, ${s.due ? `'${s.due}'::timestamptz` : 'NULL'}, $4) RETURNING id`,
      [userId, courseId, s.status ?? 'active', s.progress ?? 0],
    );
    return { enrolmentId: e.id as string, userId };
  };
  const notices = async (userId: string) =>
    ds.query(`SELECT event_key, title, body, action_url, action_label FROM "${SCHEMA}".notifications WHERE user_id = $1 AND event_key = 'enrolment_reminder'`, [userId]);

  let admin: ReturnType<typeof as>;
  let adminCookie: string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Enrol Remind Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    courseId = (await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ('Workplace Safety', 'workplace-safety', 'Short', $1, $1, 'published') RETURNING id`,
      [adminId],
    ))[0].id;
    adminCookie = await signIn(ADMIN.email, ADMIN.password);
    admin = as(adminCookie);
  });

  afterAll(async () => {
    await app.close();
  });

  it('R-01 the learner gets a "Course reminder" notice with progress and due date, and the detail shows when it was sent', async () => {
    const { enrolmentId, userId } = await enrol({ due: '2026-12-12T06:30:00Z', progress: 40 });
    const res = (await remind(adminCookie, enrolmentId).expect(201)).body;
    expect(typeof res.last_reminded_at).toBe('string');

    const [n] = await notices(userId);
    expect(n).toMatchObject({
      title: 'Reminder: Workplace Safety',
      body: 'Your admin reminded you to continue this course. It is due on 12 Dec. You are 40% done.',
      action_url: `/courses/${enrolmentId}`,
      action_label: 'Continue course',
    });
    const detail = (await admin.get(`/api/v1/admin/enrolments/${enrolmentId}`).expect(200)).body;
    expect(detail.enrolment.last_reminded_at).toBe(res.last_reminded_at);
  });

  it('R-02 with no due date the notice leaves the date out', async () => {
    const { enrolmentId, userId } = await enrol({ progress: 0 });
    await remind(adminCookie, enrolmentId).expect(201);
    expect((await notices(userId))[0].body).toBe('Your admin reminded you to continue this course. You are 0% done.');
  });

  it('R-03 a second reminder within 24 hours is refused and sends nothing; after 24 hours it works again', async () => {
    const { enrolmentId, userId } = await enrol();
    await remind(adminCookie, enrolmentId).expect(201);
    const again = await remind(adminCookie, enrolmentId).expect(409);
    expect(again.body.code ?? again.body.error?.code).toBe('reminder_too_soon');
    expect(await notices(userId)).toHaveLength(1);

    await ds.query(`UPDATE "${SCHEMA}".enrolments SET last_reminded_at = now() - interval '25 hours' WHERE id = $1`, [enrolmentId]);
    await remind(adminCookie, enrolmentId).expect(201);
    expect(await notices(userId)).toHaveLength(2);
  });

  it('R-04 only active enrolments can be reminded', async () => {
    const { enrolmentId, userId } = await enrol({ status: 'completed' });
    const res = await remind(adminCookie, enrolmentId).expect(409);
    expect(res.body.code ?? res.body.error?.code).toBe('enrolment_not_active');
    expect(await notices(userId)).toHaveLength(0);
  });

  it('R-05 when "Course reminder" is switched off, nothing is sent and the time is not saved', async () => {
    await admin.patch('/api/v1/admin/notification-settings/enrolment_reminder', { in_app_enabled: false }).expect(200);
    const { enrolmentId, userId } = await enrol();
    const res = await remind(adminCookie, enrolmentId).expect(409);
    expect(res.body.code ?? res.body.error?.code).toBe('reminder_off');
    expect(await notices(userId)).toHaveLength(0);
    const [row] = await ds.query(`SELECT last_reminded_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId]);
    expect(row.last_reminded_at).toBeNull();
    await admin.patch('/api/v1/admin/notification-settings/enrolment_reminder', { in_app_enabled: true }).expect(200);
  });

  it('R-06 an instructor not on the course and a learner cannot send one', async () => {
    const { enrolmentId, userId } = await enrol();
    await person('instructor', 'instructor@enrolremind.test', 'Instructor@12345');
    await remind(await signIn('instructor@enrolremind.test', 'Instructor@12345'), enrolmentId).expect(403);
    await person('learner', 'learner@enrolremind.test', 'Learner@12345');
    await remind(await signIn('learner@enrolremind.test', 'Learner@12345'), enrolmentId).expect(403);
    expect(await notices(userId)).toHaveLength(0);
  });
});
