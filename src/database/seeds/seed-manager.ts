// src/database/seeds/seed-manager.ts
//
// Idempotent seed — creates (or updates) a MANAGER user in an existing tenant
// and gives them a few direct reports so the "My Team" surface has data.
//
//   SEED_MANAGER_PASSWORD=… npm run seed:manager          # dev tenant
//   SEED_MANAGER_PASSWORD=… npm run seed:manager -- acme  # target the 'acme' tenant
//
// Config (env, with CLI/default fallback):
//   SEED_MANAGER_PASSWORD     REQUIRED — no default, the seed refuses to run without it
//   SEED_TENANT_SUBDOMAIN     default: 'dev'         (or CLI arg 1)
//   SEED_MANAGER_EMAIL        default: 'manager@gmail.com'
//   SEED_MANAGER_NAME         default: 'Manager Demo'
//   SEED_MANAGER_REPORTS      default: '4'           (# of learners to assign)
import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { emailHash, encryptEmail } from '../../common/crypto/email-crypto';
import { upsertSeedIdentity } from './identity-seed.util';

async function run(): Promise<void> {
  const subdomain = (process.env.SEED_TENANT_SUBDOMAIN || process.argv[2] || 'dev').toLowerCase();
  const email = (process.env.SEED_MANAGER_EMAIL || 'manager@gmail.com').toLowerCase();
  // No fallback on purpose: a baked-in default password would ship a known
  // credential to every environment this seed is ever run in.
  const password = process.env.SEED_MANAGER_PASSWORD;
  if (!password) {
    console.error(
      '❌ SEED_MANAGER_PASSWORD is required (no default).\n' +
        '   e.g. SEED_MANAGER_PASSWORD="$(openssl rand -base64 18)" npm run seed:manager',
    );
    process.exit(1);
  }
  const name = process.env.SEED_MANAGER_NAME || 'Manager Demo';
  const reportCount = Math.max(0, Number(process.env.SEED_MANAGER_REPORTS ?? 4));

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const ds = app.get(DataSource);

    // Resolve the tenant schema.
    const tenant = (await ds.query(
      'SELECT schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL LIMIT 1',
      [subdomain],
    )) as Array<{ schema_name: string }>;
    if (!tenant.length) {
      console.error(`❌ Tenant '${subdomain}' not found. Seed the tenant first (npm run seed:tenant -- ${subdomain}).`);
      process.exit(1);
    }
    // Schema-qualify every table (safe against connection pooling; identifier is from our own tenants table).
    const s = `"${tenant[0].schema_name}"`;
    const passwordHash = await bcrypt.hash(password, 10);

    // Upsert the user by email (create, or refresh password + reactivate).
    const existing = (await ds.query(`SELECT id FROM ${s}.users WHERE email_hash = $1 LIMIT 1`, [emailHash(email)])) as Array<{ id: string }>;
    // The login is the person's (public.identities, DEC-23).
    const identityId = await upsertSeedIdentity(ds, email, passwordHash);
    let userId: string;
    if (existing.length) {
      userId = existing[0].id;
      await ds.query(`UPDATE ${s}.users SET name = $2, status = 'active', identity_id = $3, updated_at = now() WHERE id = $1`,
        [userId, name, identityId]);
      console.log(`ℹ️  User ${email} already existed — password + name refreshed.`);
    } else {
      const inserted = (await ds.query(
        `INSERT INTO ${s}.users (email_hash, email_enc, name, status, identity_id) VALUES ($1, $2, $3, 'active', $4) RETURNING id`,
        [emailHash(email), encryptEmail(email), name, identityId],
      )) as Array<{ id: string }>;
      userId = inserted[0].id;
      console.log(`✅ Created user ${email}.`);
    }
    // Keep the cross-tenant membership index in step (central login, pickers).
    await ds.query(
      `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       SELECT $1, $2, t.id, $3, 'active', $4 FROM public.tenants t WHERE t.schema_name = $5
       ON CONFLICT (email_hash, tenant_id)
       DO UPDATE SET tenant_user_id = EXCLUDED.tenant_user_id, identity_id = EXCLUDED.identity_id,
                     status = 'active', updated_at = now()`,
      [emailHash(email), encryptEmail(email), userId, identityId, tenant[0].schema_name],
    );

    // Ensure roles: manager (+ learner so they can also be enrolled).
    for (const role of ['manager', 'learner']) {
      await ds.query(`INSERT INTO ${s}.user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id, role) DO NOTHING`,
        [userId, role]);
    }

    // Give them direct reports if they have none yet (so "My Team" isn't empty).
    const current = (await ds.query(`SELECT count(*)::int c FROM ${s}.users WHERE manager_id = $1`, [userId])) as Array<{ c: number }>;
    if (current[0].c === 0 && reportCount > 0) {
      const assigned = (await ds.query(
        `UPDATE ${s}.users SET manager_id = $1, updated_at = now()
         WHERE id IN (
           SELECT id FROM ${s}.users
           WHERE status = 'active' AND id <> $1 AND manager_id IS DISTINCT FROM $1
           ORDER BY created_at
           LIMIT $2
         ) RETURNING name`,
        [userId, reportCount],
      )) as Array<{ name: string }>;
      console.log(`✅ Assigned ${assigned.length} direct report(s): ${assigned.map((r) => r.name).join(', ') || '(none available)'}`);
    } else {
      console.log(`ℹ️  Manager already has ${current[0].c} direct report(s) — leaving as-is.`);
    }

    console.log(`\n🎉 Manager ready — log in at https://${subdomain}.localtest.me with ${email} / ${password}`);
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('❌ seed-manager failed:', err);
  process.exit(1);
});
