// src/database/seeds/seed-admin.ts
//
// Idempotent seed — creates (or repairs) a TENANT ADMIN in an existing tenant.
// Unlike seed-tenant, this does not provision a workspace: it targets a tenant
// that is already there, and is the supported way to get back into one when the
// admin password is lost or the account has locked itself out.
//
// It sets the password, re-activates the user, CLEARS ANY LOCKOUT, guarantees
// the tenant_admin + learner roles, and mirrors the row into
// public.user_directory so central login resolves it.
//
//   SEED_ADMIN_PASSWORD=… npm run seed:admin -- acme
//   SEED_ADMIN_EMAIL=admin@gmail.com SEED_ADMIN_PASSWORD=… npm run seed:admin -- acme
//
// One shot for a fresh environment — provisions the tenant too if it is missing:
//   SEED_ADMIN_CREATE_TENANT=1 SEED_ADMIN_PASSWORD=… npm run seed:admin -- demo
//
// On a prod server (production deps only, no ts-node):
//   SEED_ADMIN_PASSWORD=… node dist/database/seeds/seed-admin.js acme
//
// Config (env, with CLI/default fallback):
//   SEED_ADMIN_PASSWORD       REQUIRED — no default, the seed refuses to run without it
//   SEED_TENANT_SUBDOMAIN     default: 'dev'               (or CLI arg 1)
//   SEED_ADMIN_EMAIL          default: 'admin@gmail.com'
//   SEED_ADMIN_NAME           default: 'Admin User'
//   SEED_ADMIN_CREATE_TENANT  '1' to provision the tenant when it doesn't exist
//                             yet (default: fail with a pointer to seed:tenant)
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

async function run(): Promise<void> {
  const subdomain = (
    process.env.SEED_TENANT_SUBDOMAIN ||
    process.argv[2] ||
    'dev'
  ).toLowerCase();
  const email = normalizeEmail(process.env.SEED_ADMIN_EMAIL || 'admin@gmail.com');
  // No fallback on purpose: this seed is built into dist and runs on prod
  // servers, so a baked-in default would be a known admin credential there.
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    console.error(
      '❌ SEED_ADMIN_PASSWORD is required (no default).\n' +
        '   e.g. SEED_ADMIN_PASSWORD="$(openssl rand -base64 18)" npm run seed:admin -- ' +
        subdomain,
    );
    process.exit(1);
  }
  const name = process.env.SEED_ADMIN_NAME || 'Admin User';
  const createTenant = process.env.SEED_ADMIN_CREATE_TENANT === '1';

  // The seed writes the hash directly, so it bypasses the check every other
  // entry point runs. Warn rather than refuse — a throwaway dev password is a
  // legitimate use — but make the gap visible.
  const failed = new PasswordService().validatePolicy(password);
  if (failed.length > 0) {
    console.warn(
      `⚠️  This password fails the app's own policy (${failed.join(', ')}).\n` +
        "   Login will still accept it, but the user cannot re-set it to the same\n" +
        '   value through Forgot Password. Do not use it on a live tenant.',
    );
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);

    const lookup = async () =>
      (await ds.query(
        'SELECT id, schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL LIMIT 1',
        [subdomain],
      )) as Array<{ id: string; schema_name: string }>;

    const hash = emailHash(email);
    const passwordHash = await bcrypt.hash(password, 10);

    let tenant = await lookup();
    if (!tenant.length) {
      if (!createTenant) {
        console.error(
          `❌ Tenant '${subdomain}' not found.
` +
            `   Provision it first (npm run seed:tenant -- ${subdomain}), or re-run this
` +
            '   seed with SEED_ADMIN_CREATE_TENANT=1 to have it created here.',
        );
        process.exit(1);
      }
      // Provisioning already creates the schema, the DDL, baseline settings,
      // the first admin (with these very credentials) and the directory row,
      // so the upsert below simply finds that user and is a no-op refresh.
      await app.get(TenantProvisioningService).provision({
        subdomain,
        name: `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Workspace`,
        kind: 'paid',
        authMode: 'both',
        firstAdminEmail: email,
        firstAdminName: name,
        firstAdminPasswordHash: passwordHash,
      });
      console.log(`✅ Provisioned tenant '${subdomain}'.`);
      tenant = await lookup();
    }

    // Schema-qualify every table (safe against connection pooling; the
    // identifier comes from our own tenants table, not from user input).
    const s = `"${tenant[0].schema_name}"`;
    const tenantId = tenant[0].id;

    // Upsert by email_hash — email_enc is non-deterministic and can't be matched.
    const existing = (await ds.query(
      `SELECT id FROM ${s}.users WHERE email_hash = $1 LIMIT 1`,
      [hash],
    )) as Array<{ id: string }>;

    // The login is the person's (public.identities, DEC-23): set the password
    // there and clear any lockout, so the admin is usable immediately.
    const identityId = await upsertSeedIdentity(ds, email, passwordHash);

    let userId: string;
    if (existing.length) {
      userId = existing[0].id;
      await ds.query(
        `UPDATE ${s}.users
         SET name = $2, status = 'active', identity_id = $3, updated_at = now()
         WHERE id = $1`,
        [userId, name, identityId],
      );
      console.log(`ℹ️  User ${email} already existed — password reset, lockout cleared.`);
    } else {
      const inserted = (await ds.query(
        `INSERT INTO ${s}.users (email_hash, email_enc, name, status, identity_id)
         VALUES ($1, $2, $3, 'active', $4) RETURNING id`,
        [hash, encryptEmail(email), name, identityId],
      )) as Array<{ id: string }>;
      userId = inserted[0].id;
      console.log(`✅ Created user ${email}.`);
    }

    // Roles: tenant_admin + learner (§7.3 layering, same pair provisioning gives
    // the first admin) — so they can also be enrolled in courses.
    for (const role of ['tenant_admin', 'learner']) {
      await ds.query(
        `INSERT INTO ${s}.user_roles (user_id, role) VALUES ($1, $2)
         ON CONFLICT (user_id, role) DO NOTHING`,
        [userId, role],
      );
    }

    // Mirror into the cross-tenant directory (Pattern 2) — central login looks
    // the address up here before it knows which tenant to route to.
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)
       ON CONFLICT (email_hash, tenant_id)
       DO UPDATE SET tenant_user_id = EXCLUDED.tenant_user_id,
                     identity_id = EXCLUDED.identity_id,
                     status = 'active',
                     updated_at = now()`,
      [hash, encryptEmail(email), tenantId, userId, identityId],
    );

    // Any session issued under the old password should not outlive it.
    // NOTE: for UPDATE/DELETE the pg driver hands back [rows, rowCount], not the
    // bare row array an INSERT/SELECT returns — read the count, not `.length`.
    const [, revokedCount] = (await ds.query(
      `UPDATE ${s}.sessions SET revoked_at = now(), revoked_reason = 'user_revoked'
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    )) as [unknown[], number];
    if (revokedCount > 0) console.log(`ℹ️  Revoked ${revokedCount} active session(s).`);

    console.log(
      `\n🎉 Tenant admin ready — log in at https://${subdomain}.localtest.me with ${email} / ${password}`,
    );
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('❌ seed-admin failed:', err);
  process.exit(1);
});
