// test/e2e/enrolment-expiry.e2e-spec.ts
//
// LF5 (DEC-106): validity is how long a completion counts. Completing sets expires_at =
// completion + validity days; a job marks completed enrolments Expired once that passes;
// an expired course still opens read-only, and progress can no longer change.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { EnrolmentExpiryService } from '../../src/modules/enrolments/enrolment-expiry.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

const DAY = 86_400_000;

describe('Course validity ends a completion (LF5)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  let expiry: EnrolmentExpiryService;
  const SUB = 'enrolexpiry';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@enrolexpiry.test', password: 'Admin@12345' };
  let userId: string;
  let cookie: string;
  let courseNo = 0;

  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
  const post = (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);
  const patch = (url: string, body: object) => http().patch(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body);

  /** A published course with one required text lesson and an enrolment for the admin. */
  const setup = async (o: { validity?: number | null; status?: string; expires?: string | null }) => {
    courseNo += 1;
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status, validity_period_days)
       VALUES ($1, $2, 'Short', $3, $3, 'published', $4) RETURNING id`,
      [`Course ${courseNo}`, `course-${courseNo}`, userId, o.validity ?? null],
    );
    const [mod] = await ds.query(`INSERT INTO "${SCHEMA}".modules (course_id, title, sort_order) VALUES ($1, 'M1', 0) RETURNING id`, [c.id]);
    const [les] = await ds.query(
      `INSERT INTO "${SCHEMA}".lessons (course_id, module_id, title, content_type, sort_order, is_required) VALUES ($1, $2, 'Read me', 'text', 0, true) RETURNING id`,
      [c.id, mod.id],
    );
    await ds.query(`INSERT INTO "${SCHEMA}".lesson_text (lesson_id, content_html) VALUES ($1, '<p>Hello</p>')`, [les.id]);
    const expires = o.expires === undefined ? null : o.expires;
    const [e] = await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, total_required_lessons, completed_at, expires_at)
       VALUES ($1, $2, 'individual', $3, 1, ${o.status === 'completed' ? 'now()' : 'NULL'}, ${expires ? `now() + interval '${expires}'` : 'NULL'})
       RETURNING id`,
      [userId, c.id, o.status ?? 'active'],
    );
    return { enrolmentId: e.id as string, lessonId: les.id as string };
  };
  const row = async (id: string) =>
    (await ds.query(`SELECT status, completed_at, expires_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [id]))[0];

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    expiry = app.get(EnrolmentExpiryService);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Enrol Expiry Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    userId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
    const login = await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('E-01 completing a course with validity sets expires_at to completion + validity days', async () => {
    const { enrolmentId, lessonId } = await setup({ validity: 30 });
    await patch(`/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}/position`, { scrolled_to_bottom: true }).expect(200);
    await ds.query(`UPDATE "${SCHEMA}".lesson_progress SET first_accessed_at = now() - interval '1 hour' WHERE lesson_id = $1`, [lessonId]); // OP182: real time to read it
    await post(`/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}/complete`).expect((r) => {
      if (r.status >= 300) throw new Error(`complete failed: ${r.status} ${JSON.stringify(r.body)}`);
    });
    const e = await row(enrolmentId);
    expect(e.status).toBe('completed');
    expect(new Date(e.expires_at).getTime() - new Date(e.completed_at).getTime()).toBe(30 * DAY);
  });

  it('E-02 a completed enrolment whose validity has passed becomes Expired; others do not', async () => {
    const past = await setup({ status: 'completed', expires: '-1 day' });
    const future = await setup({ status: 'completed', expires: '5 days' });
    const never = await setup({ status: 'completed', expires: null });
    const active = await setup({ status: 'active', expires: '-1 day' });
    await expiry.syncTenant(SCHEMA);
    expect((await row(past.enrolmentId)).status).toBe('expired');
    expect((await row(future.enrolmentId)).status).toBe('completed');
    expect((await row(never.enrolmentId)).status).toBe('completed');
    expect((await row(active.enrolmentId)).status).toBe('active');
  });

  it('E-03 running twice changes nothing the second time, and the all-workspace run reaches this workspace', async () => {
    const a = await setup({ status: 'completed', expires: '-2 days' });
    await expiry.syncAll();
    expect((await row(a.enrolmentId)).status).toBe('expired');
    expect(await expiry.syncTenant(SCHEMA)).toEqual({ expired: 0 });
  });

  it('E-04 an expired course opens read-only: course page and lessons load, progress cannot change', async () => {
    const { enrolmentId, lessonId } = await setup({ status: 'completed', expires: '-1 day' });
    await expiry.syncTenant(SCHEMA);
    const course = await get(`/api/v1/learner/courses/${enrolmentId}`).expect(200);
    expect(JSON.stringify(course.body)).toContain('expired');
    await get(`/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}`).expect(200);
    await post(`/api/v1/learner/courses/${enrolmentId}/lessons/${lessonId}/complete`).expect(409);
  });
});
