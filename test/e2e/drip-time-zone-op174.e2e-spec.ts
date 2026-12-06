// test/e2e/drip-time-zone-op174.e2e-spec.ts
//
// OP174, OP173 (DEC-218 Q6, Q7; batch 7 answer a): the workspace time zone setting, filled once
// from the first workspace admin's browser; fixed unlock dates are calendar days that open at
// 12:00 AM in that zone; days after enrolment count calendar days from the enrolment day.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { addDays, dayInZone, startOfDayInZone } from '../../src/common/time-zone';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { TENANT_MIGRATIONS } from '../../src/database/tenant-migrations';
import { cookiesFrom, createTestApp, hostFor, testCategoryId } from './helpers';

describe('Workspace time zone and unlock days (OP174, OP173)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'droptz';
  const FRESH = 'droptzfirst';
  const PW = 'Known@12345';
  const ADMIN = { email: 'admin@droptz.test', password: 'Admin@12345' };
  const FRESH_ADMIN = { email: 'admin@droptzfirst.test', password: 'Admin@12345' };

  const http = () => request(app.getHttpServer());
  const client = (sub: string, cookie: string) => ({
    get: (url: string) => http().get(`/api/v1${url}`).set('Host', hostFor(sub)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(`/api/v1${url}`).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
    patch: (url: string, body: object = {}) => http().patch(`/api/v1${url}`).set('Host', hostFor(sub)).set('Cookie', cookie).send(body),
  });
  const signIn = async (sub: string, email: string, password: string) =>
    client(sub, cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(sub)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  const changes = (schema: string) =>
    ds.query(`SELECT before_value, after_value FROM "${schema}".audit_logs WHERE action = 'settings.updated' ORDER BY created_at, id`);
  let admin: ReturnType<typeof client>;
  const staff: Record<string, ReturnType<typeof client>> = {};

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    for (const [sub, a, name] of [[SUB, ADMIN, 'Drip Zone Corp'], [FRESH, FRESH_ADMIN, 'Drip Zone First Corp']] as const) {
      await app.get(TenantProvisioningService).provision({
        subdomain: sub, name, kind: 'paid', authMode: 'both',
        firstAdminEmail: a.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(a.password, 10),
      });
    }
    admin = await signIn(SUB, ADMIN.email, ADMIN.password);
    for (const role of ['manager', 'instructor', 'learner']) {
      const email = `${role}@${FRESH}.test`;
      const fresh = await signIn(FRESH, FRESH_ADMIN.email, FRESH_ADMIN.password);
      await fresh.post('/users', { email, name: role, roles: [role], password: PW, mustChangePassword: false }).expect(201);
      staff[role] = await signIn(FRESH, email, PW);
    }
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('TZE-01 the time zone is saved and read back in its modern name, and the change is in the Changes log', async () => {
    expect((await admin.get('/admin/tenant-settings').expect(200)).body.time_zone).toBe('Asia/Kolkata');
    expect((await admin.patch('/admin/tenant-settings', { time_zone: 'America/New_York' }).expect(200)).body.time_zone).toBe('America/New_York');
    expect((await admin.get('/admin/tenant-settings').expect(200)).body.time_zone).toBe('America/New_York');
    const rows = await changes(`tenant_${SUB}`);
    expect(rows.at(-1)).toMatchObject({ before_value: { time_zone: 'Asia/Kolkata' }, after_value: { time_zone: 'America/New_York' } });
    await admin.patch('/admin/tenant-settings', { time_zone: 'Asia/Calcutta' }).expect(200);
    expect((await admin.get('/admin/tenant-settings').expect(200)).body.time_zone).toBe('Asia/Kolkata');
    await admin.patch('/admin/tenant-settings', { time_zone: 'America/New_York' }).expect(200);
  });

  it('TZE-02 a zone that does not exist is refused with a message; other roles cannot change it', async () => {
    const bad = await admin.patch('/admin/tenant-settings', { time_zone: 'Mars/Base' }).expect(400);
    expect(bad.body).toMatchObject({ code: 'invalid_time_zone', message: 'Choose a time zone from the list.' });
    await admin.patch('/admin/tenant-settings', { time_zone: null }).expect(400);
    for (const role of ['manager', 'instructor', 'learner']) {
      await staff[role].patch('/admin/tenant-settings', { time_zone: 'UTC' }).expect(403);
    }
  });

  it('TZE-03 with no zone set yet, India time is used', async () => {
    const fresh = await signIn(FRESH, FRESH_ADMIN.email, FRESH_ADMIN.password);
    expect((await fresh.get('/admin/tenant-settings').expect(200)).body.time_zone).toBe('Asia/Kolkata');
    const [row] = await ds.query(`SELECT timezone_set_at FROM "tenant_${FRESH}".tenant_settings`);
    expect(row.timezone_set_at).toBeNull();
  });

  it('TZE-04 manager, instructor and learner sign-ins never fill the zone', async () => {
    for (const role of ['manager', 'instructor', 'learner']) {
      await staff[role].post('/admin/tenant-settings/browser-time-zone', { time_zone: 'Europe/London' }).expect(403);
    }
    const [row] = await ds.query(`SELECT timezone_display, timezone_set_at FROM "tenant_${FRESH}".tenant_settings`);
    expect(row).toMatchObject({ timezone_display: 'Asia/Kolkata', timezone_set_at: null });
  });

  it('TZE-05 the first admin sign-in saves the browser zone once; a later admin from another zone does not change it', async () => {
    const fresh = await signIn(FRESH, FRESH_ADMIN.email, FRESH_ADMIN.password);
    expect((await fresh.post('/admin/tenant-settings/browser-time-zone', { time_zone: 'America/New_York' }).expect(200)).body)
      .toEqual({ time_zone: 'America/New_York', filled: true });
    expect((await changes(`tenant_${FRESH}`)).at(-1)).toMatchObject({ after_value: { time_zone: 'America/New_York' } });
    expect((await fresh.post('/admin/tenant-settings/browser-time-zone', { time_zone: 'Europe/London' }).expect(200)).body)
      .toEqual({ time_zone: 'America/New_York', filled: false });
    await fresh.post('/admin/tenant-settings/browser-time-zone', { time_zone: 'Mars/Base' }).expect(400);
    expect((await fresh.get('/admin/tenant-settings').expect(200)).body.time_zone).toBe('America/New_York');
  });

  it('TZE-06 a zone saved in General settings is never replaced by a browser zone', async () => {
    const [row] = await ds.query(`SELECT timezone_set_at FROM "tenant_${SUB}".tenant_settings`);
    expect(row.timezone_set_at).not.toBeNull(); // set by the saves in TZE-01
    expect((await admin.post('/admin/tenant-settings/browser-time-zone', { time_zone: 'Asia/Tokyo' }).expect(200)).body)
      .toEqual({ time_zone: 'America/New_York', filled: false });
  });

  describe('builder and learner', () => {
    let courseId = '';
    let moduleId = '';
    let fixedLesson = '';
    let daysLesson = '';
    let enrolmentId = '';
    const SCHEMA = `tenant_${SUB}`;

    beforeAll(async () => {
      courseId = (await admin.post('/admin/courses', { category_id: await testCategoryId(app, SUB), title: 'Zone course', short_description: 'OP174' }).expect(201)).body.id;
      moduleId = (await admin.post(`/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body.id;
      fixedLesson = (await admin.post(`/admin/modules/${moduleId}/lessons`, { title: 'Fixed', content_type: 'text' }).expect(201)).body.id;
      daysLesson = (await admin.post(`/admin/modules/${moduleId}/lessons`, { title: 'Days', content_type: 'text' }).expect(201)).body.id;
      const learnerId = (await admin.post('/users', { email: `learner@${SUB}.test`, name: 'Learner', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201)).body.id;
      [{ id: enrolmentId }] = await ds.query(
        `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
        [learnerId, courseId],
      );
    });

    it('TZE-07 the builder tree sends the calendar day and the workspace zone; bad days are refused', async () => {
      await admin.patch(`/admin/lessons/${fixedLesson}`, { unlock_date: '2099-11-29' }).expect(200);
      await admin.patch(`/admin/modules/${moduleId}`, { unlock_date: '2099-12-01' }).expect(200);
      const tree = (await admin.get(`/admin/courses/${courseId}/tree`).expect(200)).body;
      expect(tree.workspace_time_zone).toBe('America/New_York');
      const mod = tree.modules.find((x: { id: string }) => x.id === moduleId);
      expect(mod.unlock_date).toBe('2099-12-01');
      expect(mod.lessons.find((x: { id: string }) => x.id === fixedLesson).unlock_date).toBe('2099-11-29');
      for (const bad of ['2099-1-5', '29/11/2099', '2099-11-29T00:00:00Z']) {
        await admin.patch(`/admin/lessons/${fixedLesson}`, { unlock_date: bad }).expect(400);
      }
      const notADay = await admin.patch(`/admin/lessons/${fixedLesson}`, { unlock_date: '2099-02-30' }).expect(400);
      expect(notADay.body).toMatchObject({ code: 'invalid_unlock_date', message: 'Unlock date must be a real date like 2026-12-31.' });
      await admin.patch(`/admin/modules/${moduleId}`, { unlock_date: null }).expect(200);
      const after = (await admin.get(`/admin/courses/${courseId}/tree`).expect(200)).body.modules.find((x: { id: string }) => x.id === moduleId);
      expect(after.unlock_date).toBeNull();
    });

    it('TZE-08 a New York workspace: the learner gets New York 12:00 AM for a fixed date and for days after enrolment', async () => {
      const learner = await signIn(SUB, `learner@${SUB}.test`, PW);
      const lessonsOf = async () =>
        (await learner.get(`/learner/courses/${enrolmentId}`).expect(200)).body.modules.flatMap((m: { lessons: unknown[] }) => m.lessons) as Array<{ id: string; unlock_at: string | null }>;

      await ds.query(`UPDATE "${SCHEMA}".courses SET drip_mode = 'scheduled', schedule_granularity = 'lesson', schedule_date_mode = 'absolute' WHERE id = $1`, [courseId]);
      expect((await lessonsOf()).find((l) => l.id === fixedLesson)?.unlock_at).toBe('2099-11-29T05:00:00.000Z');

      await ds.query(`UPDATE "${SCHEMA}".courses SET schedule_date_mode = 'relative_enrolment' WHERE id = $1`, [courseId]);
      await admin.patch(`/admin/lessons/${daysLesson}`, { unlock_offset_days: 7 }).expect(200);
      const [{ enrolled_at: enrolledAt }] = await ds.query(`SELECT enrolled_at FROM "${SCHEMA}".enrolments WHERE id = $1`, [enrolmentId]);
      const expected = startOfDayInZone(addDays(dayInZone(new Date(enrolledAt), 'America/New_York'), 7), 'America/New_York').toISOString();
      expect((await lessonsOf()).find((l) => l.id === daysLesson)?.unlock_at).toBe(expected);
    });
  });

  it('TZE-09 the migration turns an old fixed date into its day in the workspace zone, and a second run changes nothing', async () => {
    const SCHEMA = `tenant_${FRESH}`;
    const ddl = TENANT_MIGRATIONS.find((x) => x.name === 'op174-workspace-time-zone-and-unlock-day')!.ddl(SCHEMA);
    await ds.query(`UPDATE "${SCHEMA}".tenant_settings SET timezone_display = 'Asia/Kolkata'`);
    const course = (await signIn(FRESH, FRESH_ADMIN.email, FRESH_ADMIN.password));
    const courseId = (await course.post('/admin/courses', { category_id: await testCategoryId(app, FRESH), title: 'Old dates', short_description: 'x' }).expect(201)).body.id;
    const moduleId = (await course.post(`/admin/courses/${courseId}/modules`, { title: 'M' }).expect(201)).body.id;
    const lessonId = (await course.post(`/admin/modules/${moduleId}/lessons`, { title: 'L', content_type: 'text' }).expect(201)).body.id;
    // The old shape: midnight of an Indian admin's browser, saved as a moment.
    await ds.query(`ALTER TABLE "${SCHEMA}".lessons ADD COLUMN unlock_absolute_at TIMESTAMPTZ`);
    await ds.query(`ALTER TABLE "${SCHEMA}".modules ADD COLUMN unlock_absolute_at TIMESTAMPTZ`);
    await ds.query(`UPDATE "${SCHEMA}".lessons SET unlock_absolute_at = '2026-11-28T18:30:00Z', unlock_date = NULL WHERE id = $1`, [lessonId]);
    await ds.query(`UPDATE "${SCHEMA}".modules SET unlock_absolute_at = '2026-12-04T18:30:00Z', unlock_date = NULL WHERE id = $1`, [moduleId]);

    await ds.query(ddl);
    const day = async () => (await ds.query(
      `SELECT to_char(l.unlock_date, 'YYYY-MM-DD') l, to_char(m.unlock_date, 'YYYY-MM-DD') m
         FROM "${SCHEMA}".lessons l JOIN "${SCHEMA}".modules m ON m.id = l.module_id WHERE l.id = $1`, [lessonId]))[0];
    expect(await day()).toEqual({ l: '2026-11-29', m: '2026-12-05' });
    const old = await ds.query(
      `SELECT count(*)::int n FROM information_schema.columns WHERE table_schema = $1 AND column_name = 'unlock_absolute_at'`, [SCHEMA]);
    expect(old[0].n).toBe(0);

    await ds.query(ddl);
    expect(await day()).toEqual({ l: '2026-11-29', m: '2026-12-05' });
  });
});
