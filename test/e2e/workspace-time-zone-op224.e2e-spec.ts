// test/e2e/workspace-time-zone-op224.e2e-spec.ts
//
// OP224 (user 2026-12-10, a): dates the api works out follow the workspace time zone
// (tenant_settings.timezone_display), not a fixed India time: the admin Dashboard, course
// analytics, learner Home "lessons this week", the reminder notice and the new sign-in email.
// (The certificate date is checked in certificate-layout.spec.ts, OP224-E4.)
//
// The test zone is Pacific/Kiritimati (UTC+14), 8.5 hours ahead of India. Each check puts one row
// a minute after that zone's period start (month, week or day), which in India time is still the
// period before. The boundaries are worked out by the database at run time, so the tests do not
// depend on today's date (OP239).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { DashboardCacheService } from '../../src/modules/admin-dashboard/cache/dashboard-cache.service';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

const ZONE = 'Pacific/Kiritimati';

describe('Workspace time zone in api dates (OP224)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'tz224';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@tz224.test', password: 'Admin@12345' };
  const PW = 'Known@12345';
  const sentMail: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  const login = (email: string, password: string, headers: Record<string, string> = {}) => {
    const r = http().post('/api/v1/auth/login').set('Host', hostFor(SUB));
    for (const [k, v] of Object.entries(headers)) r.set(k, v);
    return r.send({ email, password });
  };
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await login(email, password).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;

  const q = (sql: string, params: unknown[] = []) => ds.query(sql.replace(/\bT\./g, `"${SCHEMA}".`), params);
  const setZone = (zone: string) => q(`UPDATE T.tenant_settings SET timezone_display = $1`, [zone]);
  /** A minute after the start of this month / week / day in the zone, and that period's first day. */
  const justAfterStart = async (unit: 'month' | 'week' | 'day', zone = ZONE) =>
    (await ds.query(
      `SELECT (date_trunc($1, now() AT TIME ZONE $2::text) AT TIME ZONE $2::text) + interval '1 minute' AS at,
              to_char(date_trunc($1, now() AT TIME ZONE $2::text), 'YYYY-MM-DD') AS first_day`,
      [unit, zone],
    ))[0] as { at: Date; first_day: string };
  const addLearner = async (email: string, roles = ['learner']) =>
    (await admin.post('/api/v1/users', { email, name: email.split('@')[0], roles, password: PW, mustChangePassword: false }).expect(201)).body.id as string;
  /** A published course with one text lesson; returns the course and lesson ids. */
  const makeCourse = async (title: string) => {
    const courseId = (await admin.post('/api/v1/admin/courses', { category_id: await testCategoryId(app, SUB), title, short_description: 'x' }).expect(201)).body.id as string;
    const modId = (await admin.post(`/api/v1/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body.id as string;
    const lessonId = (await admin.post(`/api/v1/admin/modules/${modId}/lessons`, { title: 'L', content_type: 'text' }).expect(201)).body.id as string;
    await q(`UPDATE T.courses SET status = 'published', published_at = now() WHERE id = $1`, [courseId]);
    return { courseId, lessonId };
  };
  const enrol = async (userId: string, courseId: string) =>
    (await q(`INSERT INTO T.enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`, [userId, courseId]))[0].id as string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (msg: MailMessage) => {
      sentMail.push(msg);
      return true;
    });
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'TZ 224 Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);

  });

  afterEach(() => setZone('Asia/Kolkata')); // the default a new workspace gets

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('OP224-E1 Dashboard "completions this month" counts by the workspace month', async () => {
    const { courseId } = await makeCourse('E1 course');
    const learner = await addLearner('e1@tz224.test');
    const at = (await justAfterStart('month')).at;
    await q(`UPDATE T.enrolments SET status = 'completed', completed_at = $2 WHERE id = $1`, [await enrol(learner, courseId), at]);

    await setZone(ZONE);
    await app.get(DashboardCacheService).delete(SUB);
    const s = (await admin.get('/api/v1/admin/dashboard/summary').expect(200)).body;
    expect(s.kpis.course_completions_this_month.value).toBe(1);
  });

  it('OP224-E2 learner Home "lessons finished this week" counts by the workspace week', async () => {
    const { courseId, lessonId } = await makeCourse('E2 course');
    const learnerId = await addLearner('e2@tz224.test');
    const enrolmentId = await enrol(learnerId, courseId);
    const { at, first_day } = await justAfterStart('week');
    await q(
      `INSERT INTO T.lesson_progress (enrolment_id, lesson_id, user_id, course_id, status, completed_at) VALUES ($1, $2, $3, $4, 'completed', $5)`,
      [enrolmentId, lessonId, learnerId, courseId, at],
    );

    await setZone(ZONE);
    const learner = await signIn('e2@tz224.test', PW);
    const weeks = (await learner.get('/api/v1/learner/home').expect(200)).body.weekly_lessons as Array<{ week_start: string; lessons: number }>;
    expect(weeks.find((w) => w.week_start === first_day)?.lessons).toBe(1);
  });

  it('OP224-E3 course analytics count enrolments by the workspace day', async () => {
    const { courseId } = await makeCourse('E3 course');
    const enrolmentId = await enrol(await addLearner('e3@tz224.test'), courseId);
    const { at, first_day } = await justAfterStart('day');
    await q(`UPDATE T.enrolments SET enrolled_at = $2 WHERE id = $1`, [enrolmentId, at]);

    await setZone(ZONE);
    const trend = (await admin.get(`/api/v1/admin/courses/${courseId}/progress-analytics?range=7`).expect(200)).body.trend as Array<{ bucket_start: string; enrolled: number }>;
    expect(trend.find((b) => b.bucket_start === first_day)?.enrolled).toBe(1);
  });

  it('OP224-E5 the reminder notice gives the due date in the workspace time zone', async () => {
    const { courseId } = await makeCourse('E5 course');
    const learnerId = await addLearner('e5@tz224.test');
    const enrolmentId = await enrol(learnerId, courseId);
    // 03:00 UTC on 21 Dec = 20 Dec evening in New York, 21 Dec morning in India.
    await q(`UPDATE T.enrolments SET due_date = '2026-12-21T03:00:00Z' WHERE id = $1`, [enrolmentId]);

    await setZone('America/New_York');
    await admin.post(`/api/v1/admin/enrolments/${enrolmentId}/remind`).expect((r) => expect(r.status).toBeLessThan(300));
    const [{ body }] = await q(`SELECT body FROM T.notifications WHERE user_id = $1 AND event_key = 'enrolment_reminder'`, [learnerId]);
    expect(body).toContain('It is due on 20 Dec.');
  });

  it('OP224-E6 the new sign-in email gives the time in the workspace zone with its short name; "IST" for India', async () => {
    const email = 'e6.admin@tz224.test';
    await addLearner(email, ['learner', 'tenant_admin']);
    const ua = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' };
    const newSignIn = () => sentMail.filter((m) => m.to === email && /New sign-in/.test(m.subject));
    await login(email, PW, ua).expect(200); // first device: no email

    await login(email, PW, ua).expect(200); // no device cookie = new browser, India (default)
    expect(newSignIn()).toHaveLength(1);
    expect(newSignIn()[0].text).toMatch(/ IST\b/);

    await setZone('America/New_York');
    await login(email, PW, ua).expect(200);
    expect(newSignIn()).toHaveLength(2);
    expect(newSignIn()[1].text).toMatch(/ GMT-[45]\b/); // EST or EDT, whichever is in force
    expect(newSignIn()[1].text).not.toMatch(/ IST\b/);
  });
});
