// test/e2e/dashboard-lf49.e2e-spec.ts
//
// LF49 (user 2026-11-13, option C + HR and owner sections): the admin dashboard summary
// tells the admin what to do next (Get started, Waiting for you) and adds on-time rate,
// learning hours, progress by department, plan and usage, new joiners and due dates ahead.
// Learner Home gets "not_started" with due dates (active enrolments only).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { DashboardCacheService } from '../../src/modules/admin-dashboard/cache/dashboard-cache.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Dashboard: what to do next, HR and owner sections (LF49)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'dashlf49';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@dashlf49.test', password: 'Admin@12345' };
  const PW = 'Known@12345';

  const http = () => request(app.getHttpServer());
  const client = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie),
    post: (url: string, body: object = {}) => http().post(url).set('Host', hostFor(SUB)).set('Cookie', cookie).send(body),
  });
  const signIn = async (email: string, password: string) =>
    client(cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]));
  let admin: ReturnType<typeof client>;
  let adminId = '';

  /** Fresh numbers: the summary is cached for 5 minutes, so tests clear it first (the refresh endpoint is rate limited). */
  const summary = async () => {
    await app.get(DashboardCacheService).delete(SUB);
    return (await admin.get('/api/v1/admin/dashboard/summary').expect(200)).body;
  };
  const q = (sql: string, params: unknown[] = []) => ds.query(sql.replace(/\bT\./g, `"${SCHEMA}".`), params);
  const course = async (title: string, status: 'draft' | 'published', extra = '') => {
    const [c] = await q(
      `INSERT INTO T.courses (title, slug, short_description, owner_id, created_by, status, published_at)
       VALUES ($1, $2, 'Short', $3, $3, $4, ${status === 'published' ? 'now()' : 'NULL'}) RETURNING id`,
      [title, title.toLowerCase().replace(/\W+/g, '-'), adminId, status],
    );
    if (extra) await q(`UPDATE T.courses SET ${extra} WHERE id = $1`, [c.id]);
    return c.id as string;
  };
  const enrol = async (userId: string, courseId: string, set: string) => {
    const [e] = await q(
      `INSERT INTO T.enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active') RETURNING id`,
      [userId, courseId],
    );
    await q(`UPDATE T.enrolments SET ${set} WHERE id = $1`, [e.id]);
    return e.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB, name: 'Dash LF49 Corp', kind: 'paid', authMode: 'both',
      firstAdminEmail: ADMIN.email, firstAdminName: 'Admin', firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    admin = await signIn(ADMIN.email, ADMIN.password);
    [{ user_id: adminId }] = await q(`SELECT user_id FROM T.user_roles WHERE role = 'tenant_admin' LIMIT 1`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('D49-01 a new workspace: Get started all open, nothing waiting, empty HR sections, plan with usage', async () => {
    const s = await summary();
    expect(s.setup).toEqual({ logo_set: false, courses: 0, published: 0, learners: 0, assigned: 0, hidden: false });
    expect(s.waiting).toEqual([]);
    expect(s.on_time_rate).toEqual({ value: null, previous_value: null, due_count: 0 });
    expect(s.learning_hours_total).toBe(0);
    expect(s.departments).toEqual([]);
    expect(s.new_joiners).toEqual({ total: 0, items: [] });
    expect(s.due_ahead).toHaveLength(4);
    expect(s.due_ahead.every((w: { due: number }) => w.due === 0)).toBe(true);
    expect(new Date(`${s.due_ahead[0].week_start}T00:00:00Z`).getUTCDay()).toBe(1); // weeks start on Monday
    expect(s.plan).toMatchObject({ users_used: 1, storage_used_bytes: 0 });
    expect(s.trend_chart.completion_points).toHaveLength(6);
    expect(s.warnings).toEqual([]);
  });

  it('D49-02 "Hide this" is admin only and remembered for the workspace', async () => {
    await admin.post('/api/v1/users', { email: 'learner1@dashlf49.test', name: 'Learner One', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201);
    const learner = await signIn('learner1@dashlf49.test', PW);
    await learner.post('/api/v1/admin/dashboard/setup/hide').expect(403);

    await admin.post('/api/v1/admin/dashboard/setup/hide').expect(204);
    const s = (await admin.get('/api/v1/admin/dashboard/summary').expect(200)).body; // hide clears the cache itself
    expect(s.setup.hidden).toBe(true);
    expect(s.setup.learners).toBe(1);
  });

  it('D49-03 Waiting for you: overdue learners, old invites, old drafts; with the oldest date; most urgent first', async () => {
    const [{ id: overdueUser }] = await q(`SELECT id FROM T.users WHERE name = 'Learner One'`);
    const live = await course('Waiting course', 'published');
    await enrol(overdueUser, live, `due_date = now() - interval '3 days', is_overdue = true`);
    await admin.post('/api/v1/users', { email: 'invited@dashlf49.test', name: 'Invited Long Ago', roles: ['learner'] }).expect(201);
    await q(`UPDATE T.users SET created_at = now() - interval '8 days' WHERE name = 'Invited Long Ago'`);
    await admin.post('/api/v1/users', { email: 'invited2@dashlf49.test', name: 'Invited Today', roles: ['learner'] }).expect(201);
    await course('Old draft', 'draft', `updated_at = now() - interval '15 days'`);
    await course('Fresh draft', 'draft');

    const s = await summary();
    const byType = Object.fromEntries((s.waiting as { type: string; oldest_at: string }[]).map((w) => [w.type, w]));
    expect(byType.learners_overdue).toMatchObject({ count: 1, action_route: '/admin/reports/overdue-at-risk' });
    expect(Date.now() - new Date(byType.learners_overdue.oldest_at).getTime()).toBeGreaterThan(2.9 * 86_400_000);
    expect(byType.invites_pending).toMatchObject({ count: 1 }); // the one invited today is not waiting yet
    expect(byType.drafts_stale).toMatchObject({ count: 1 }); // the fresh draft is not stale
    expect((s.waiting as { type: string }[]).map((w) => w.type)).toEqual(['learners_overdue', 'invites_pending', 'drafts_stale']);
    // The old alert wording no longer claims "7 days or more".
    expect(s.alerts.find((a: { type: string }) => a.type === 'learners_at_risk').detail).toBe('Past the due date on an active course');
  });

  it('D49-04 on-time rate, completions trend and the four-part course bars', async () => {
    const [{ id: u }] = await q(`SELECT id FROM T.users WHERE name = 'Learner One'`);
    // Compare with before: D49-03's overdue course may also have fallen due this month.
    const before = (await summary()).on_time_rate;
    const c = await course('Rate course', 'published');
    // Due earlier this month: one finished before its due date, one still open (late).
    // Halfway between the IST month start (as the app counts it) and now, so the due dates
    // fall in "this month" at any time, even in the first minutes of the 1st (OP239).
    const monthStart = `(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
    const dueThisMonth = `${monthStart} + (now() - ${monthStart}) / 2`;
    const done = await enrol(u, c, `due_date = ${dueThisMonth}, completed_at = ${dueThisMonth} - interval '20 minutes', status = 'completed', started_at = ${dueThisMonth} - interval '1 hour'`);
    const c2 = await course('Rate course two', 'published');
    await enrol(u, c2, `due_date = ${dueThisMonth}, started_at = ${dueThisMonth} - interval '1 hour', is_overdue = true`);

    const s = await summary();
    expect(s.on_time_rate.due_count).toBe(before.due_count + 2);
    // Before: only late ones (0 on time). After: exactly one on time out of the new total.
    expect(s.on_time_rate.value).toBe(Math.round(100 / s.on_time_rate.due_count));
    // The completion counts in the IST week (from Monday) it happened in, which is not
    // always the current week (OP239: a run just after Monday 00:00 IST).
    const [{ wk }] = await q(`SELECT to_char(date_trunc('week', completed_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS wk FROM T.enrolments WHERE id = $1`, [done]);
    const point = s.trend_chart.completion_points.find((p: { week_start: string }) => p.week_start === wk);
    expect(point?.value).toBeGreaterThanOrEqual(1);
    const rate = s.top_courses.find((t: { title: string }) => t.title === 'Rate course');
    expect(rate).toMatchObject({ done: 1, in_progress: 0, not_started: 0, overdue: 0 });
    const two = s.top_courses.find((t: { title: string }) => t.title === 'Rate course two');
    expect(two).toMatchObject({ done: 0, overdue: 1 });
  });

  it('D49-05 progress by department: most overdue first, "no department" last', async () => {
    const [{ id: dept }] = await q(`INSERT INTO T.departments (name) VALUES ('Operations') RETURNING id`);
    await q(`INSERT INTO T.departments (name) VALUES ('Empty team')`);
    await q(`UPDATE T.users SET department_id = $1 WHERE name = 'Learner One'`, [dept]);
    const s = await summary();
    expect(s.departments[0]).toMatchObject({ department_id: dept, name: 'Operations' });
    expect(s.departments[0].overdue).toBeGreaterThanOrEqual(1);
    expect(s.departments.find((d: { name: string }) => d.name === 'Empty team')).toBeUndefined(); // nothing assigned
  });

  it('D49-06 new joiners: last 30 days only, behind first, remind goes to the overdue course', async () => {
    const [{ id: u1 }] = await q(`SELECT id FROM T.users WHERE name = 'Learner One'`);
    await q(`UPDATE T.users SET joining_date = (now() AT TIME ZONE 'Asia/Kolkata')::date - 10 WHERE id = $1`, [u1]);
    const [{ id: overdueEnrolment }] = await q(`SELECT id FROM T.enrolments WHERE user_id = $1 AND is_overdue ORDER BY due_date LIMIT 1`, [u1]);
    await admin.post('/api/v1/users', { email: 'new@dashlf49.test', name: 'Brand New', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201);
    await q(`UPDATE T.users SET joining_date = (now() AT TIME ZONE 'Asia/Kolkata')::date - 2 WHERE name = 'Brand New'`);
    await admin.post('/api/v1/users', { email: 'old@dashlf49.test', name: 'Joined Long Ago', roles: ['learner'], password: PW, mustChangePassword: false }).expect(201);
    await q(`UPDATE T.users SET joining_date = (now() AT TIME ZONE 'Asia/Kolkata')::date - 40 WHERE name = 'Joined Long Ago'`);

    const s = await summary();
    expect(s.new_joiners.total).toBe(2); // no joining date or older than 30 days: not listed
    expect(s.new_joiners.items[0]).toMatchObject({ name: 'Learner One', status: 'behind', department: 'Operations', remind_enrolment_id: overdueEnrolment });
    expect(s.new_joiners.items[1]).toMatchObject({ name: 'Brand New', status: 'just_joined', assigned: 0, remind_enrolment_id: null });
  });

  it('D49-07 due dates ahead counts this week and the next three; plan shows the user limit', async () => {
    const [{ id: u }] = await q(`SELECT id FROM T.users WHERE name = 'Brand New'`);
    const c = await course('Due later', 'published');
    await enrol(u, c, `due_date = now() + interval '8 days'`);
    await ds.query(`UPDATE public.tenants SET max_users = 50 WHERE subdomain = $1`, [SUB]);

    const s = await summary();
    const total = s.due_ahead.reduce((n: number, w: { due: number }) => n + w.due, 0);
    expect(total).toBeGreaterThanOrEqual(1);
    expect(s.due_ahead.slice(1, 3).reduce((n: number, w: { due: number }) => n + w.due, 0)).toBeGreaterThanOrEqual(1); // +8 days = next or the week after
    expect(s.plan.users_max).toBe(50);
    const [{ n }] = await q(`SELECT count(*)::int n FROM T.users WHERE deleted_at IS NULL AND status IN ('active','pending_invite','locked')`);
    expect(s.plan.users_used).toBe(n);
  });

  it('D49-08 learner Home "not_started": active courses not started, with the due date; cancelled left out', async () => {
    const [{ id: u }] = await q(`SELECT id FROM T.users WHERE name = 'Brand New'`);
    const cancelled = await course('Cancelled one', 'published');
    await enrol(u, cancelled, `status = 'cancelled', cancelled_at = now()`);
    const learner = await signIn('new@dashlf49.test', PW);
    const home = (await learner.get('/api/v1/learner/home').expect(200)).body;
    const titles = home.not_started.map((n: { course: { title: string } }) => n.course.title);
    expect(titles).toContain('Due later');
    expect(titles).not.toContain('Cancelled one');
    expect(home.not_started.find((n: { course: { title: string } }) => n.course.title === 'Due later').due_date).not.toBeNull();
  });
});
