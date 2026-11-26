// test/e2e/sec93-guards.e2e-spec.ts
//
// SEC93 part 3 (batch 35): L2 changes to the shared user list touch only this workspace's row;
// L5 sign-ins at the same moment never pass the device limit; L6 sign-out only ends a session
// named by a token we signed.
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { ACCESS_COOKIE } from '../../src/modules/auth/auth.constants';
import { cookiesFrom, createTestApp, hostFor } from './helpers';

describe('SEC93 LMS guards (part 3)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'sec93guards';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@sec93guards.test', password: 'Admin@12345' };
  let adminId: string;
  let tenantId: string;
  const http = () => request(app.getHttpServer());
  const login = () => http().post('/api/v1/auth/login').set('Host', hostFor(SUB)).send(ADMIN);
  const liveSessions = async () =>
    Number((await ds.query(`SELECT count(*)::int AS n FROM "${SCHEMA}".sessions WHERE user_id = $1 AND revoked_at IS NULL`, [adminId]))[0].n);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'SEC93 Guards',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
    [{ id: tenantId }] = await ds.query(`SELECT id FROM public.tenants WHERE subdomain = $1`, [SUB]);
    [{ id: adminId }] = await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('L2 deactivating a person changes only this workspace\'s row in the shared user list', async () => {
    const cookie = cookiesFrom((await login().expect(200)).headers['set-cookie'] as unknown as string[]);
    const created = await http().post('/api/v1/users').set('Host', hostFor(SUB)).set('Cookie', cookie)
      .send({ email: 'l2-learner@sec93guards.test', name: 'L2 Learner', roles: ['learner'] }).expect(201);
    const userId = created.body.id as string;
    // Another workspace's row that happens to carry the same tenant user id (a clash the code must never follow).
    const [other] = await ds.query(`SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1`, [tenantId]);
    const [real] = await ds.query(`SELECT email_enc, email_hash, identity_id FROM public.user_directory WHERE tenant_id = $1 AND tenant_user_id = $2`, [tenantId, userId]);
    await ds.query(
      `INSERT INTO public.user_directory (email_enc, email_hash, identity_id, tenant_id, tenant_user_id, status) VALUES ($1, $2, $3, $4, $5, 'active')`,
      [real.email_enc, real.email_hash, real.identity_id, other.id, userId],
    );
    await http().post(`/api/v1/users/${userId}/deactivate`).set('Host', hostFor(SUB)).set('Cookie', cookie).send({}).expect((r) => expect(r.status).toBeLessThan(300));
    const rows: { tenant_id: string; status: string }[] = await ds.query(
      `SELECT tenant_id, status FROM public.user_directory WHERE tenant_user_id = $1`, [userId],
    );
    expect(rows.find((r) => r.tenant_id === tenantId)?.status).toBe('deactivated');
    expect(rows.find((r) => r.tenant_id === other.id)?.status).toBe('active');
    await ds.query(`DELETE FROM public.user_directory WHERE tenant_id = $1 AND tenant_user_id = $2`, [other.id, userId]);
  });

  it('L5 eight sign-ins at the same moment still leave at most 3 live sessions (the device limit)', async () => {
    await ds.query(`UPDATE "${SCHEMA}".sessions SET revoked_at = now(), revoked_reason = 'user_logout' WHERE user_id = $1 AND revoked_at IS NULL`, [adminId]);
    const results = await Promise.all(Array.from({ length: 8 }, () => login()));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await liveSessions()).toBeLessThanOrEqual(3);
  });

  it('L6 sign-out with a made-up token naming a real session ends nothing; a real sign-out still works', async () => {
    const res = await login().expect(200);
    const [session] = await ds.query(
      `SELECT id, access_token_jti FROM "${SCHEMA}".sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`, [adminId],
    );
    const forged = new JwtService({ secret: 'not-our-secret-0123456789abcdef0123' }).sign({ sub: adminId, tenant_id: tenantId, jti: session.access_token_jti });
    await http().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', `${ACCESS_COOKIE}=${forged}`).expect(204);
    const [still] = await ds.query(`SELECT revoked_at FROM "${SCHEMA}".sessions WHERE id = $1`, [session.id]);
    expect(still.revoked_at).toBeNull();

    const real = cookiesFrom(res.headers['set-cookie'] as unknown as string[]);
    await http().post('/api/v1/auth/logout').set('Host', hostFor(SUB)).set('Cookie', real).expect(204);
    const [ended] = await ds.query(`SELECT revoked_at FROM "${SCHEMA}".sessions WHERE id = $1`, [session.id]);
    expect(ended.revoked_at).not.toBeNull();
  });
});
