// test/e2e/dashboard-deleted-courses.e2e-spec.ts
//
// LF42 (user 2026-11-08, option A): a deleted course is gone from what the dashboard says
// exists now. "Active courses" (this month and the last-month figure) and Top courses leave
// it out; history (completions, certificates, trend, activity) is not part of this item.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Dashboard leaves out deleted courses (LF42)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'dashdeleted';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@dashdeleted.test', password: 'Admin@12345' };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Dash Deleted Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const [a] = await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`);
    // All three published 60 days ago; one live, one deleted just now, one deleted 45 days ago
    // (before the last-month comparison point, so it counts in neither figure).
    const courses: [string, string, string | null][] = [
      ['Live course', 'live-course', null],
      ['Deleted today', 'deleted-today', `now()`],
      ['Deleted long ago', 'deleted-long-ago', `now() - interval '45 days'`],
    ];
    for (const [title, slug, deletedAt] of courses) {
      const [c] = await ds.query(
        `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status, published_at, deleted_at)
         VALUES ($1, $2, 'Short', $3, $3, 'published', now() - interval '60 days', ${deletedAt ?? 'NULL'}) RETURNING id`,
        [title, slug, a.user_id],
      );
      await ds.query(
        `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status) VALUES ($1, $2, 'individual', 'active')`,
        [a.user_id, c.id],
      );
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('D-01 Active courses and Top courses leave out deleted courses', async () => {
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    const cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    await request(app.getHttpServer()).post('/api/v1/admin/dashboard/refresh').set('Host', hostFor(SUB)).set('Cookie', cookie).expect(204);
    const res = await request(app.getHttpServer()).get('/api/v1/admin/dashboard/summary').set('Host', hostFor(SUB)).set('Cookie', cookie).expect(200);

    // This month: only the live course. Last month: live + the one deleted today (it still existed then).
    expect(res.body.kpis.active_courses.value).toBe(1);
    expect(res.body.kpis.active_courses.previous_value).toBe(2);
    expect(res.body.kpis.active_courses.delta_percent).toBe(-50);

    const titles = (res.body.top_courses as { title: string }[]).map((t) => t.title);
    expect(titles).toEqual(['Live course']);
  });
});
