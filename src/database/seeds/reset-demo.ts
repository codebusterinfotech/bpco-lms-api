// src/database/seeds/reset-demo.ts
//
// DESTRUCTIVE. Wipes every tenant in the database and rebuilds a single clean
// demo workspace with two known accounts — the "start from scratch" button for
// a dev/demo box.
//
//   SEED_RESET_CONFIRM=elevity_hub npm run seed:reset-demo
//
// The confirmation must be the DATABASE NAME the seed is pointed at, so the
// command cannot be pasted out of a chat log into the wrong environment and
// still work. It also refuses to run under NODE_ENV=production without a
// second explicit opt-in. Nothing here is recoverable — there is no undo.
//
// What it DROPS:
//   - every tenant_* schema (all users, courses, enrolments, certificates)
//   - public.tenants and, by FK cascade, user_directory, subscriptions,
//     invoices, billing_overrides, audit logs, signups
//   - the certificate registry / verification index / id counters
//   - subdomain reservations
//
// What it KEEPS (platform catalog + DDL state, not per-tenant data):
//   - migrations, plans, notification_event_types, notification_templates
//   - platform_settings, system_config, super_admins
//
// What it CREATES afterwards:
//   - tenant 'demo-box' (SEED_RESET_SUBDOMAIN; 'demo' is a reserved name since 2026-10-30)
//   - admin@gmail.com    - tenant_admin + learner
//   - learner@gmail.com  - learner
//
// Config (env):
//   SEED_RESET_CONFIRM       REQUIRED - must equal DATABASE_NAME
//   SEED_RESET_SUBDOMAIN     default: 'demo-box'
//   SEED_RESET_PASSWORD      default: '123456'  (both accounts)
//   SEED_RESET_ADMIN_EMAIL   default: 'admin@gmail.com'
//   SEED_RESET_LEARNER_EMAIL default: 'learner@gmail.com'
//   SEED_RESET_ALLOW_PROD    '1' to override the NODE_ENV=production refusal
import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { emailHash, encryptEmail, normalizeEmail } from '../../common/crypto/email-crypto';
import { PasswordService } from '../../modules/auth/services/password.service';
import { TenantProvisioningService } from '../provisioning/tenant-provisioning.service';
import { upsertSeedIdentity } from './identity-seed.util';

/** Per-tenant public tables that no FK from tenants reaches. */
const EXTRA_TABLES = [
  'public.certificate_registry',
  'public.certificate_verification_index',
  'public.certificate_id_counters',
  'public.subdomain_reservations',
  'public.identity_password_reset_tokens',
  'public.identity_logins',
  'public.identities',
];

async function run(): Promise<void> {
  const dbName = process.env.DATABASE_NAME ?? '';
  if (!dbName || process.env.SEED_RESET_CONFIRM !== dbName) {
    console.error(
      'Refusing to wipe anything.\n' +
        `   This seed deletes every tenant in '${dbName || '(DATABASE_NAME unset)'}' on ` +
        `${process.env.DATABASE_HOST ?? '?'}.\n` +
        `   Re-run as:  SEED_RESET_CONFIRM=${dbName || '<database name>'} npm run seed:reset-demo`,
    );
    process.exit(1);
  }
  if (process.env.NODE_ENV === 'production' && process.env.SEED_RESET_ALLOW_PROD !== '1') {
    console.error(
      'NODE_ENV=production. This seed destroys every tenant.\n' +
        '   If that is genuinely what you want, set SEED_RESET_ALLOW_PROD=1 as well.',
    );
    process.exit(1);
  }

  const subdomain = (process.env.SEED_RESET_SUBDOMAIN || 'demo-box').toLowerCase();
  const password = process.env.SEED_RESET_PASSWORD || '123456';
  const adminEmail = normalizeEmail(process.env.SEED_RESET_ADMIN_EMAIL || 'admin@gmail.com');
  const learnerEmail = normalizeEmail(process.env.SEED_RESET_LEARNER_EMAIL || 'learner@gmail.com');

  // The seed writes bcrypt hashes directly, so it bypasses the check every
  // other entry point runs. Warn rather than refuse - a demo box wants a
  // memorable password - but keep the gap visible.
  const failed = new PasswordService().validatePolicy(password);
  if (failed.length > 0) {
    console.warn(
      `WARNING: '${password}' fails the app's own password policy (${failed.join(', ')}).\n` +
        '   Login accepts it, but neither account can re-set it to the same value\n' +
        '   through Forgot Password. Fine for a demo box, not for anything real.\n',
    );
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);

    // ---- 1. wipe ---------------------------------------------------------
    const schemas = (await ds.query(
      // starts_with, not LIKE: '_' is a LIKE wildcard and escaping it inside a
      // template literal is a trap (`\_` collapses to a plain underscore).
      `SELECT schema_name FROM information_schema.schemata
       WHERE starts_with(schema_name, 'tenant_')`,
    )) as Array<{ schema_name: string }>;
    for (const row of schemas) {
      await ds.query(`DROP SCHEMA IF EXISTS "${row.schema_name}" CASCADE`);
    }
    const names = schemas.map((r) => r.schema_name).join(', ');
    console.log(`Dropped ${schemas.length} tenant schema(s)${names ? `: ${names}` : ''}`);

    // TRUNCATE ... CASCADE rather than DELETE: some children (invoices,
    // platform_audit_logs) are ON DELETE NO ACTION and would block a delete.
    await ds.query('TRUNCATE public.tenants CASCADE');
    await ds.query(`TRUNCATE ${EXTRA_TABLES.join(', ')} CASCADE`);
    console.log('Cleared tenants + dependent public rows (catalog and migrations kept).');

    // ---- 2. rebuild ------------------------------------------------------
    const passwordHash = await bcrypt.hash(password, 10);
    const tenant = await app.get(TenantProvisioningService).provision({
      subdomain,
      name: `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Workspace`,
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: adminEmail,
      firstAdminName: 'Admin User',
      firstAdminPasswordHash: passwordHash,
    });
    // Provisioning already made the admin (tenant_admin + learner) and its
    // public.user_directory mirror, so only the learner is left to add.
    console.log(`Provisioned tenant '${tenant.subdomain}' with admin ${adminEmail}.`);

    const s = `"${tenant.schemaName}"`;
    const learnerHash = emailHash(learnerEmail);
    const learnerIdentityId = await upsertSeedIdentity(ds, learnerEmail, passwordHash);
    const inserted = (await ds.query(
      `INSERT INTO ${s}.users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, $3, 'active', $4) RETURNING id`,
      [learnerHash, encryptEmail(learnerEmail), 'Learner Demo', learnerIdentityId],
    )) as Array<{ id: string }>;
    const learnerId = inserted[0].id;

    await ds.query(`INSERT INTO ${s}.user_roles (user_id, role) VALUES ($1, 'learner')`, [
      learnerId,
    ]);
    // Central login resolves an address here before it knows the tenant.
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      [learnerHash, encryptEmail(learnerEmail), tenant.id, learnerId, learnerIdentityId],
    );
    console.log(`Created learner ${learnerEmail}.`);

    console.log(
      `\nFresh '${subdomain}' workspace - log in at https://${subdomain}.localtest.me\n` +
        `   ${adminEmail.padEnd(20)} / ${password}   (tenant_admin)\n` +
        `   ${learnerEmail.padEnd(20)} / ${password}   (learner)`,
    );
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('reset-demo failed:', err);
  process.exit(1);
});
