// test/e2e/sign-in-events-storage.e2e-spec.ts
//
// OP71 (DEC-186) part 1: storage for the audit log's two tabs. Sign-ins get their own table
// (sign_in_events), which replaces failed_login_attempts; audit_logs gets actor_role and
// course_id; failed sign-ins at app.elevityhub.com for an unknown email go to a public table.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { createTestApp, hostFor } from './helpers';

describe('Sign-in events storage (OP71 part 1)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'signinstore';
  const SCHEMA = `tenant_${SUB}`;
  const ADMIN = { email: 'admin@signinstore.test', password: 'Admin@12345' };

  const exists = async (name: string) =>
    (await ds.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [name]))[0].ok as boolean;
  const columns = async (table: string) =>
    (
      (await ds.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`, [
        SCHEMA,
        table,
      ])) as Array<{ column_name: string }>
    ).map((c) => c.column_name);

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Sign-in Store Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: ADMIN.email,
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash(ADMIN.password, 10),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('SE-01 a new workspace has sign_in_events, the new audit_logs columns, and no failed_login_attempts', async () => {
    expect(await exists(`"${SCHEMA}".sign_in_events`)).toBe(true);
    expect(await exists(`"${SCHEMA}".failed_login_attempts`)).toBe(false);
    expect(await columns('audit_logs')).toEqual(expect.arrayContaining(['actor_role', 'course_id']));
    expect(await exists('public.platform_sign_in_events')).toBe(true);
  });

  it('SE-02 a wrong password is saved in sign_in_events with a masked email only', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Host', hostFor(SUB))
      .send({ email: ADMIN.email, password: 'Wrong@12345' })
      .expect(401);
    const rows = await ds.query(
      `SELECT e.*, u.id AS admin_id FROM "${SCHEMA}".sign_in_events e LEFT JOIN "${SCHEMA}".users u ON u.id = e.user_id
       WHERE e.reason = 'wrong_password' ORDER BY e.occurred_at DESC LIMIT 1`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event: 'sign_in', result: 'failed', method: 'password', source: 'workspace' });
    expect(rows[0].user_id).toBe(rows[0].admin_id);
    expect(rows[0].email_masked).not.toContain('admin@');
    expect(rows[0].email_hash).toHaveLength(64);
  });

  it('SE-03 old failed_login_attempts rows move to sign_in_events, the old table goes, and a second run changes nothing', async () => {
    // The table as it was before OP71, with two old rows.
    await ds.query(`
      CREATE TABLE "${SCHEMA}".failed_login_attempts (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        email VARCHAR(255) NOT NULL,
        email_hash CHAR(64),
        user_id UUID REFERENCES "${SCHEMA}".users(id),
        ip_address INET,
        user_agent TEXT,
        reason VARCHAR(30) NOT NULL,
        attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const [old1] = await ds.query(
      `INSERT INTO "${SCHEMA}".failed_login_attempts (email, email_hash, ip_address, user_agent, reason, attempted_at)
       VALUES ('jo•••@old.test', repeat('a', 64), '49.36.1.2', 'Safari', 'no_user', '2026-10-01T10:00:00Z') RETURNING id`,
    );
    const [old2] = await ds.query(
      `INSERT INTO "${SCHEMA}".failed_login_attempts (email, email_hash, reason) VALUES ('ad•••@old.test', repeat('b', 64), 'locked') RETURNING id`,
    );
    const before = Number((await ds.query(`SELECT count(*) FROM "${SCHEMA}".sign_in_events`))[0].count);

    await applyTenantMigrations(ds, SCHEMA);
    await applyTenantMigrations(ds, SCHEMA);

    expect(await exists(`"${SCHEMA}".failed_login_attempts`)).toBe(false);
    expect(Number((await ds.query(`SELECT count(*) FROM "${SCHEMA}".sign_in_events`))[0].count)).toBe(before + 2);
    const [moved] = await ds.query(`SELECT * FROM "${SCHEMA}".sign_in_events WHERE id = $1`, [old1.id]);
    expect(moved).toMatchObject({
      event: 'sign_in',
      result: 'failed',
      reason: 'no_user',
      method: 'password',
      source: 'workspace',
      email_masked: 'jo•••@old.test',
      ip_address: '49.36.1.2',
      user_agent: 'Safari',
    });
    expect(new Date(moved.occurred_at).toISOString()).toBe('2026-10-01T10:00:00.000Z');
    expect((await ds.query(`SELECT reason FROM "${SCHEMA}".sign_in_events WHERE id = $1`, [old2.id]))[0].reason).toBe('locked');
  });
});
