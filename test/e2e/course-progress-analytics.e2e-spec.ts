// test/e2e/course-progress-analytics.e2e-spec.ts
//
// LF16 (user 2026-11-06, 1a + 2a + 3a): the course Analytics tab shows real numbers.
// The enrolment trend follows the chosen range (7 / 30 / 90 days, all time) in India time,
// and the completion mix counts every enrolment of the course once, by where it stands today.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { emailHash, encryptEmail } from '../../src/common/crypto/email-crypto';
import { IdentityService } from '../../src/database/identity/identity.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Course progress analytics (LF16)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'courseanalytics';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@courseanalytics.test', password: 'Admin@12345' };
  const INSTRUCTOR = { email: 'instructor@courseanalytics.test', password: 'Instructor@12345' };
  let adminId: string;
  let courseId: string;
  let otherCourseId: string;
  let personNo = 0;

  const http = () => request(app.getHttpServer());
  const signIn = async (email: string, password: string) =>
    cookiesFrom((await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send({ email, password }).expect(200)).headers['set-cookie'] as unknown as string[]);
  const get = (cookie: string, url: string) => http().get(url).set('Host', hostFor(SUB)).set('Cookie', cookie);
  const url = (id: string, range: string) => `/api/v1/admin/courses/${id}/progress-analytics?range=${range}`;

  /** A workspace person with one role, able to sign in. */
  const person = async (role: string, email = `p${++personNo}@courseanalytics.test`, password = 'Person@12345') => {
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
  const course = async (title: string) =>
    (await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ($1, $2, 'Short', $3, $3, 'published') RETURNING id`,
      [title, title.toLowerCase().replace(/\s+/g, '-'), adminId],
    ))[0].id as string;
  /** One enrolment with the given state; times are SQL intervals from now. */
  const enrol = async (cId: string, s: { status?: string; enrolledAgo?: string; completedAgo?: string; started?: boolean; overdue?: boolean }) => {
    const userId = await person('learner');
    await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, enrolled_at, started_at, completed_at, is_overdue)
       VALUES ($1, $2, 'individual', $3, now() - $4::interval, ${s.started ? 'now()' : 'NULL'},
               ${s.completedAgo ? `now() - '${s.completedAgo}'::interval` : 'NULL'}, $5)`,
      [userId, cId, s.status ?? 'active', s.enrolledAgo ?? '0 seconds', s.overdue ?? false],
    );
  };
  const istDay = async (ago: string) =>
    (await ds.query(`SELECT to_char((now() - $1::interval) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS d`, [ago]))[0].d as string;

  let admin: string;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Course Analytics Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    adminId = (await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`))[0].user_id;
    courseId = await course('Analytics Course');
    otherCourseId = await course('Other Course');

    await enrol(courseId, { enrolledAgo: '0 seconds' });                                         // not started
    await enrol(courseId, { enrolledAgo: '1 day', started: true });                              // in progress
    await enrol(courseId, { enrolledAgo: '3 days', started: true, overdue: true });              // overdue
    await enrol(courseId, { enrolledAgo: '3 days', status: 'completed', started: true, completedAgo: '2 days' });
    await enrol(courseId, { enrolledAgo: '40 days', status: 'completed', started: true, completedAgo: '35 days' });
    await enrol(courseId, { enrolledAgo: '5 days', status: 'cancelled' });                       // ended
    await enrol(otherCourseId, { enrolledAgo: '0 seconds' });                                    // other course: never counted

    admin = await signIn(ADMIN.email, ADMIN.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('P-01 30 days: one point per India day, enrolments and completions of this course only', async () => {
    const res = (await get(admin, url(courseId, '30')).expect(200)).body;
    expect(res.granularity).toBe('day');
    expect(res.trend).toHaveLength(30);
    const at = (d: string) => res.trend.find((p: { bucket_start: string }) => p.bucket_start === d);
    expect(res.trend[29].bucket_start).toBe(await istDay('0 seconds'));
    expect(at(await istDay('0 seconds'))).toMatchObject({ enrolled: 1, completed: 0 });
    expect(at(await istDay('3 days'))).toMatchObject({ enrolled: 2 });
    expect(at(await istDay('2 days'))).toMatchObject({ completed: 1 });
    const sum = (k: 'enrolled' | 'completed') => res.trend.reduce((s: number, p: Record<string, number>) => s + p[k], 0);
    expect(sum('enrolled')).toBe(5);   // the 40-day-old one is outside the range, the other course never counts
    expect(sum('completed')).toBe(1);
  });

  it('P-02 the range sets the points: 7 days daily, 90 days weekly, all time monthly; a bad range is refused', async () => {
    const week = (await get(admin, url(courseId, '7')).expect(200)).body;
    expect(week).toMatchObject({ range: '7', granularity: 'day' });
    expect(week.trend).toHaveLength(7);

    const quarter = (await get(admin, url(courseId, '90')).expect(200)).body;
    expect(quarter.granularity).toBe('week');
    expect(quarter.trend.length).toBeGreaterThanOrEqual(13);
    expect(quarter.trend.length).toBeLessThanOrEqual(14);

    const all = (await get(admin, url(courseId, 'all')).expect(200)).body;
    expect(all.granularity).toBe('month');
    const total = (k: string) => all.trend.reduce((s: number, p: Record<string, number>) => s + p[k], 0);
    expect(total('enrolled')).toBe(6);
    expect(total('completed')).toBe(2);

    const bad = await get(admin, url(courseId, '12')).expect(400);
    expect(bad.body.code ?? bad.body.error?.code).toBe('invalid_range');
  });

  it('P-03 the completion mix counts each enrolment once, by where it stands today', async () => {
    const res = (await get(admin, url(courseId, '30')).expect(200)).body;
    expect(res.mix).toEqual({ completed: 2, in_progress: 1, not_started: 1, overdue: 1, ended: 1 });
    expect(typeof res.generated_at).toBe('string');
  });

  it('P-04 an instructor who is not on the course cannot see it', async () => {
    await person('instructor', INSTRUCTOR.email, INSTRUCTOR.password);
    const instructor = await signIn(INSTRUCTOR.email, INSTRUCTOR.password);
    await get(instructor, url(courseId, '30')).expect(403);
  });
});
