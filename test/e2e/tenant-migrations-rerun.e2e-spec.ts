// test/e2e/tenant-migrations-rerun.e2e-spec.ts
//
// OP137 (batch 33): every deploy runs all tenant migrations again (migrate-tenants.js). An old entry
// used to set the sessions sign-out reasons back to an older, shorter list, so a workspace holding a
// session signed out for a newer reason ('password_set_by_admin', 'refresh_reuse') made the whole
// migration step fail, and with it the deploy. Running the list again must always succeed and keep
// the newest list.
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { MailMessage, MailService } from '../../src/common/services/mail.service';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { applyTenantMigrations } from '../../src/database/tenant-migrations';
import { createTestApp } from './helpers';

describe('Tenant migrations run again on every deploy (OP137)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const SUB = 'migrerun';
  const SCHEMA = `tenant_${SUB}`;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    jest.spyOn(MailService.prototype, 'send').mockImplementation(async (_msg: MailMessage) => true);
    await app.get(TenantProvisioningService).provision({
      subdomain: SUB,
      name: 'Migration Rerun Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: 'admin@migrerun.test',
      firstAdminName: 'Admin',
      firstAdminPasswordHash: await bcrypt.hash('Admin@12345', 10),
    });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('OP137-01 a workspace with sessions signed out for the newest reasons still migrates, and those reasons stay allowed', async () => {
    const userId = (await ds.query(`SELECT id FROM "${SCHEMA}".users LIMIT 1`))[0].id;
    const session = (reason: string) =>
      ds.query(
        `INSERT INTO "${SCHEMA}".sessions (user_id, access_token_jti, refresh_token_hash, client_platform, ip_address, expires_at, revoked_at, revoked_reason)
         VALUES ($1, $2, $3, 'web', '127.0.0.1', now() + interval '1 day', now(), $4)`,
        [userId, randomUUID(), randomUUID(), reason],
      );
    await session('password_set_by_admin');
    await session('refresh_reuse');

    await expect(applyTenantMigrations(ds, SCHEMA)).resolves.toBeUndefined();
    await expect(applyTenantMigrations(ds, SCHEMA)).resolves.toBeUndefined(); // and again, as the next deploy would

    // The newest list is what is left in place: a new session can still be signed out for either reason.
    await session('refresh_reuse');
    await session('password_set_by_admin');
    await expect(session('made_up_reason')).rejects.toThrow(/sessions_revoked_reason_check/);
  });
});
