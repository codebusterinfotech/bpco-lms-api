// test/e2e/dashboard-alert-links.e2e-spec.ts
//
// LF24 (user 2026-11-07, 1a + 2a): every dashboard alert action goes somewhere real.
// The storage alert opens the billing portal (action_kind 'billing'), not a page that does not exist;
// the other alerts point at admin pages (action_kind 'route').
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Dashboard alert links (LF24)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'alertlinks';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@alertlinks.test', password: 'Admin@12345' };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Alert Links Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const [a] = await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`);
    // Storage at 90% of a 1 GB plan, and one overdue learner.
    await ds.query(`UPDATE public.tenants SET storage_gb = 1 WHERE subdomain = $1`, [SUB]);
    const [c] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status, storage_bytes)
       VALUES ('Big course', 'big-course', 'Short', $1, $1, 'published', $2) RETURNING id`,
      [a.user_id, Math.round(0.9 * 1024 ** 3)],
    );
    await ds.query(
      `INSERT INTO "${SCHEMA}".enrolments (user_id, course_id, source_type, status, is_overdue) VALUES ($1, $2, 'individual', 'active', true)`,
      [a.user_id, c.id],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('A-01 the storage alert opens billing; route alerts point at real admin pages', async () => {
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200);
    const cookie = cookiesFrom(login.headers['set-cookie'] as unknown as string[]);
    // Drop any cached summary (the dashboard caches per workspace) so this reads fresh alerts.
    await request(app.getHttpServer()).post('/api/v1/admin/dashboard/refresh').set('Host', hostFor(SUB)).set('Cookie', cookie).expect(204);
    const res = await request(app.getHttpServer()).get('/api/v1/admin/dashboard/summary').set('Host', hostFor(SUB)).set('Cookie', cookie).expect(200);
    const alerts = res.body.alerts as { type: string; action_kind: string; action_route: string | null; action_label: string }[];

    const storage = alerts.find((a) => a.type === 'storage_quota_warning');
    expect(storage).toMatchObject({ action_kind: 'billing', action_route: null, action_label: 'Upgrade plan' });

    const atRisk = alerts.find((a) => a.type === 'learners_at_risk');
    expect(atRisk).toMatchObject({ action_kind: 'route', action_route: '/admin/reports/overdue-at-risk' });
    for (const a of alerts) expect(a.action_route ?? '').not.toContain('/settings/billing');
  });
});
