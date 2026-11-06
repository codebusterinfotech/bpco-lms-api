// test/e2e/publish-storage-warning.e2e-spec.ts
//
// LF22 (user 2026-11-06, 2a): the publish check warns when workspace storage is over 95% of the
// plan's limit (public.tenants.storage_gb). It used to read an old column that no longer exists,
// so it never warned.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('Publish check storage warning (LF22)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'publishstorage';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@publishstorage.test', password: 'Admin@12345' };
  const GB = 1024 ** 3;
  let admin: string;
  let courseId: string;

  const http = () => request(app.getHttpServer());
  const readiness = async () =>
    (await http().get(`/api/v1/admin/courses/${courseId}/publish-readiness`).set('Host', hostFor(SUB)).set('Cookie', admin).expect(200)).body;
  const quotaWarning = async () =>
    ((await readiness()).warnings as { code: string; message: string }[]).find((w) => w.code === 'quota_high');
  const setStorage = async (planGb: number | null, usedBytes: number) => {
    await ds.query(`UPDATE public.tenants SET storage_gb = $2 WHERE subdomain = $1`, [SUB, planGb]);
    await ds.query(`UPDATE "${SCHEMA}".courses SET storage_bytes = $2 WHERE id = $1`, [courseId, usedBytes]);
  };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Publish Storage Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    const [a] = await ds.query(`SELECT user_id FROM "${SCHEMA}".user_roles WHERE role = 'tenant_admin' LIMIT 1`);
    [{ id: courseId }] = await ds.query(
      `INSERT INTO "${SCHEMA}".courses (title, slug, short_description, owner_id, created_by, status)
       VALUES ('Storage course', 'storage-course', 'Short', $1, $1, 'draft') RETURNING id`,
      [a.user_id],
    );
    admin = cookiesFrom(
      (await http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN).expect(200)).headers['set-cookie'] as unknown as string[],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('Q-01 over 95% of the plan limit: the publish check warns with the percent', async () => {
    await setStorage(1, Math.round(0.97 * GB));
    const w = await quotaWarning();
    expect(w).toBeDefined();
    expect(w!.message).toContain('97%');
  });

  it('Q-02 at or under 95%: no warning', async () => {
    await setStorage(1, Math.round(0.5 * GB));
    expect(await quotaWarning()).toBeUndefined();
  });

  it('Q-03 no storage limit on the plan: no warning', async () => {
    await setStorage(null, 50 * GB);
    expect(await quotaWarning()).toBeUndefined();
  });
});
