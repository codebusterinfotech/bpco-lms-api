// test/e2e/session-retention.e2e-spec.ts
//
// OP101: ended sign-in sessions are removed 90 days after they end; live ones stay.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { SessionRetentionService } from '../../src/modules/auth/services/session-retention.service';
import { createTestApp } from './helpers';

describe('Session retention (OP101)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'sesretain';
  const SCHEMA = `tenant_${SUB}`;
  let userId = '';

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Session Retain Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@sesretain.test',
      firstAdminName: 'Sam Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
    userId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('SR-01 removes sessions ended over 90 days ago (revoked or run out), keeps recent ended and live ones', async () => {
    const add = (label: string, revoked: string | null, expires: string) =>
      ds.query(
        `INSERT INTO "${SCHEMA}".sessions
           (user_id, access_token_jti, refresh_token_hash, client_platform, ip_address, device_label,
            created_at, expires_at, revoked_at, revoked_reason)
         VALUES ($1, $2, $3, 'web', '10.0.0.1', $2, now() - interval '200 days',
                 now() + $4::interval, CASE WHEN $5::text IS NULL THEN NULL ELSE now() + $5::interval END,
                 CASE WHEN $5::text IS NULL THEN NULL ELSE 'user_logout' END)`,
        [userId, `sr-${label}`, `hash-sr-${label}`, expires, revoked],
      );
    await add('old-revoked', '-91 days', '+30 days'); // signed out 91 days ago
    await add('old-runout', null, '-91 days'); // ran out 91 days ago, never marked
    await add('recent-revoked', '-89 days', '+30 days'); // signed out 89 days ago
    await add('recent-runout', null, '-89 days'); // ran out 89 days ago
    await add('live', null, '+30 days'); // still signed in

    const totals = await app.get(SessionRetentionService).run();
    expect(totals.removed).toBeGreaterThanOrEqual(2);

    const left = (
      await ds.query(`SELECT device_label FROM "${SCHEMA}".sessions WHERE device_label LIKE 'sr-%' ORDER BY device_label`)
    ).map((r: { device_label: string }) => r.device_label);
    expect(left).toEqual(['sr-live', 'sr-recent-revoked', 'sr-recent-runout']);
  });
});
