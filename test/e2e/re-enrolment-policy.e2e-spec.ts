// test/e2e/re-enrolment-policy.e2e-spec.ts
//
// LF12 (DEC-107): when the LF5 expiry job expires a completion it applies the course's
// re-enrolment policy. None: just Expired. Notify only: notice to the learner and the admins.
// Auto re-enrol: a fresh new enrolment (nothing carried over), or a notice to the admins
// when it cannot run.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { EnrolmentExpiryService } from '../../src/modules/enrolments/enrolment-expiry.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const DAY = 86_400_000;

describe('Re-enrolment policy on expiry (LF12)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let expiry: EnrolmentExpiryService;
  const SUB = 'reenrolpolicy';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@reenrolpolicy.test', password: 'Admin@12345' };
  let adminId: string;
  let cookie: string;
  let n = 0;

  const http = () => request(app.getHttpServer());

  /** A learner (through the real API) with a completed, already expired enrolment in a new course. */
  const setup = async (o: { policy: string; courseStatus?: string; defaultDue?: number | null }) => {
    n += 1;
    const res = await http().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', cookie)
      .send({ email: `learner${n}@reenrolpolicy.test`, name: `Learner ${n}`, roles: ['learner'], password: 'Learner@12345', mustChangePassword: false });
    if (res.status !== 201) throw new Error(`add user: ${res.status} ${JSON.stringify(res.body)}`);
    const userId = res.body.id as string;
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status, validity_period_days, re_enrolment_policy, default_due_date_offset_days)
       VALUES ($1, $2, 'Short', $3, $3, $4, 365, $5, $6) RETURNING id`,
      [`Course ${n}`, `course-${n}`, adminId, o.courseStatus ?? 'published', o.policy, o.defaultDue ?? null],
    );
    const [mod] = await ds.query(`INSERT INTO "${SCHEMA}".modules (course_id, title, sort_order) VALUES ($1, 'M1', 0) RETURNING id`, [c.id]);
    const [les] = await ds.query(
      `INSERT INTO "${SCHEMA}".lessons (course_id, module_id, title, content_type, sort_order, is_required) VALUES ($1, $2, 'Read me', 'text', 0, true) RETURNING id`,
      [c.id, mod.id],
    );
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, total_required_lessons, lessons_completed_count, completed_at, expires_at)
       VALUES ($1, $2, 'individual', 'completed', 1, 1, now() - interval '366 days', now() - interval '1 day') RETURNING id`,
      [userId, c.id],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, completed_at) VALUES ($1, $2, $3, $4, 'completed', now() - interval '366 days')`,
      [e.id, les.id, userId, c.id],
    );
    return { userId, courseId: c.id as string, enrolmentId: e.id as string };
  };
  const enrolments = (userId: string, courseId: string) =>
    ds.query(`SELECT id, status, source_type, previous_enrolment_id, due_date FROM "${SCHEMA}".enrolments WHERE user_id = $1 AND course_id = $2 ORDER BY enrolled_at`, [userId, courseId]);
  const notices = (userId: string, courseId: string) =>
    ds.query(`SELECT event_key, action_url FROM "${SCHEMA}".notifications WHERE user_id = $1 AND metadata->>'course_id' = $2 ORDER BY created_at`, [userId, courseId]);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    expiry = app.get(EnrolmentExpiryService);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Re-enrol Policy Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('P-01 None: the course just shows Expired, no new enrolment and no notice', async () => {
    const s = await setup({ policy: 'none' });
    await expiry.syncTenant(SCHEMA);
    expect((await enrolments(s.userId, s.courseId)).map((e: { status: string }) => e.status)).toEqual(['expired']);
    expect(await notices(s.userId, s.courseId)).toEqual([]);
  });

  it('P-02 Notify only: the learner and the admins get a notice, nobody is re-enrolled', async () => {
    const s = await setup({ policy: 'notify_only' });
    await expiry.syncTenant(SCHEMA);
    expect((await enrolments(s.userId, s.courseId)).map((e: { status: string }) => e.status)).toEqual(['expired']);
    const mine = await notices(s.userId, s.courseId);
    expect(mine.map((x: { event_key: string }) => x.event_key)).toEqual(['completion_expired']);
    expect(mine[0].action_url).toBe(`/courses/${s.enrolmentId}`);
    expect((await notices(adminId, s.courseId)).map((x: { event_key: string }) => x.event_key)).toEqual(['learner_completion_expired']);
  });

  it('P-03 Auto re-enrol: a fresh new enrolment with the course default due date, and a notice that opens it', async () => {
    const s = await setup({ policy: 'auto_renew', defaultDue: 14 });
    await expiry.syncTenant(SCHEMA);
    const rows = await enrolments(s.userId, s.courseId);
    expect(rows.map((e: { status: string }) => e.status)).toEqual(['expired', 'active']);
    const fresh = rows[1];
    expect(fresh.source_type).toBe('auto_renew');
    expect(fresh.previous_enrolment_id).toBe(s.enrolmentId);
    expect(Math.abs(new Date(fresh.due_date).getTime() - (Date.now() + 14 * DAY))).toBeLessThan(60_000);
    const carried = await ds.query(`SELECT COUNT(*)::int AS c FROM "${SCHEMA}".lesson_progress WHERE enrolment_id = $1`, [fresh.id]);
    expect(carried[0].c).toBe(0); // fresh start: nothing carried over
    const mine = await notices(s.userId, s.courseId);
    expect(mine.map((x: { event_key: string }) => x.event_key)).toEqual(['re_enrolled']);
    expect(mine[0].action_url).toBe(`/courses/${fresh.id}`);
  });

  it('P-04 Auto re-enrol is skipped, with a notice to the admins, for a deactivated learner or an unpublished course', async () => {
    const off = await setup({ policy: 'auto_renew' });
    await ds.query(`UPDATE "${SCHEMA}".users SET status = 'deactivated' WHERE id = $1`, [off.userId]);
    const archived = await setup({ policy: 'auto_renew', courseStatus: 'archived' });
    await expiry.syncTenant(SCHEMA);
    for (const s of [off, archived]) {
      expect((await enrolments(s.userId, s.courseId)).map((e: { status: string }) => e.status)).toEqual(['expired']);
      expect((await notices(adminId, s.courseId)).map((x: { event_key: string }) => x.event_key)).toEqual(['auto_reenrol_skipped']);
    }
  });

  it('P-05 Auto re-enrol never makes a second active enrolment, and a second run changes nothing', async () => {
    const s = await setup({ policy: 'auto_renew' });
    await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, total_required_lessons) VALUES ($1, $2, 'individual', 'active', 1)`,
      [s.userId, s.courseId],
    );
    await expiry.syncTenant(SCHEMA);
    await expiry.syncTenant(SCHEMA);
    const rows = await enrolments(s.userId, s.courseId);
    expect(rows.filter((e: { status: string }) => e.status === 'active')).toHaveLength(1);
    expect((await notices(adminId, s.courseId)).map((x: { event_key: string }) => x.event_key)).toEqual(['auto_reenrol_skipped']);
  });

  // OP144: the admin detail page offers Re-enrol on an old enrolment only when it can work, so the
  // detail reply names the learner's other active enrolment in the course (the API refuses a second one).
  it('OP144-01 enrolment detail names the learner\'s other active enrolment in the course, and only that', async () => {
    const s = await setup({ policy: 'none' });
    await ds.query(`UPDATE "${SCHEMA}".enrolments SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [s.enrolmentId]);
    const detail = async (id: string) =>
      (await http().get(`/api/v1/admin/enrolments/${id}`).set('Host', hostFor(SUB)).set('Cookie', cookie).expect(200)).body;

    // No active enrolment yet: nothing named, Re-enrol can work.
    expect((await detail(s.enrolmentId)).active_enrolment_id).toBeNull();

    const re = await http().post(`/api/v1/admin/enrolments/${s.enrolmentId}/re-enrol`).set('Host', hostFor(SUB)).set('Cookie', cookie)
      .send({ due_date_mode: 'none' }).expect(201);
    const newId = re.body.new_enrolment.id as string;

    // The old one names the new active one; the active one never names itself.
    expect((await detail(s.enrolmentId)).active_enrolment_id).toBe(newId);
    expect((await detail(newId)).active_enrolment_id).toBeNull();
  });
});
