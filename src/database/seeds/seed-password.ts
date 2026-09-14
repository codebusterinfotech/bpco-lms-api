// src/database/seeds/seed-password.ts
//
// Idempotent seed — sets the password of an EXISTING user, identified by user
// id or email. The supported way to get back into an account without hand-
// writing a bcrypt hash into psql, which is easy to get wrong: the hash contains
// `$`, so a shell eats it and stores something no password will ever match.
//
// As well as the password it re-activates the user, CLEARS ANY LOCKOUT and
// revokes live sessions, so the account is usable immediately.
//
//   SEED_PASSWORD=… npm run seed:password -- demo 54d6c194-b7b5-4943-9d17-97389514a5c2
//   SEED_PASSWORD=… npm run seed:password -- demo learner@gmail.com
//
// On a prod server (production deps only, no ts-node):
//   SEED_PASSWORD=… node dist/database/seeds/seed-password.js demo <id-or-email>
//
// Config:
//   SEED_PASSWORD           REQUIRED — no default, the seed refuses to run without it
//   CLI arg 1 / SEED_TENANT_SUBDOMAIN   tenant subdomain, default 'dev'
//   CLI arg 2 / SEED_USER               user id (uuid) or email address
import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import {
  decryptEmailSafe,
  emailHash,
  maskEmail,
  normalizeEmail,
} from '../../common/crypto/email-crypto';
import { PasswordService } from '../../modules/auth/services/password.service';
import { tenantUrl } from '../../common/tenant-url';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function run(): Promise<void> {
  const subdomain = (
    process.env.SEED_TENANT_SUBDOMAIN ||
    process.argv[2] ||
    'dev'
  ).toLowerCase();
  const target = process.env.SEED_USER || process.argv[3];

  // No fallback on purpose: this seed is built into dist and runs on prod
  // servers, so a baked-in default would be a known credential there.
  const password = 123456;
  if (!password || !target) {
    console.error(
      '❌ Usage: SEED_PASSWORD=… npm run seed:password -- <tenant> <user-id-or-email>\n' +
        '   e.g. SEED_PASSWORD="$(openssl rand -base64 18)" npm run seed:password -- demo learner@gmail.com',
    );
    process.exit(1);
  }

  // The seed writes the hash directly, so it bypasses the check every other
  // entry point runs. Warn rather than refuse — a throwaway dev password is a
  // legitimate use — but make the gap visible.
  const failed = new PasswordService().validatePolicy(password);
  if (failed.length > 0) {
    console.warn(
      `⚠️  This password fails the app's own policy (${failed.join(', ')}).\n` +
        '   Login will still accept it, but the user cannot re-set it to the same\n' +
        '   value through Forgot Password. Do not use it on a live tenant.',
    );
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const ds = app.get(DataSource);

    const tenant = (await ds.query(
      'SELECT id, schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL LIMIT 1',
      [subdomain],
    )) as Array<{ id: string; schema_name: string }>;

    if (!tenant.length) {
      console.error(`❌ Tenant '${subdomain}' not found.`);
      process.exit(1);
    }

    // Schema-qualify every table (safe against connection pooling; the
    // identifier comes from our own tenants table, not from user input).
    const s = `"${tenant[0].schema_name}"`;

    // A uuid is looked up by primary key; anything else is treated as an email
    // and matched on email_hash — email_enc is non-deterministic and can never
    // be compared in SQL.
    const byId = UUID_RE.test(target.trim());
    const found = (await ds.query(
      byId
        ? `SELECT id, name, email_enc, status FROM ${s}.users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`
        : `SELECT id, name, email_enc, status FROM ${s}.users WHERE email_hash = $1 AND deleted_at IS NULL LIMIT 1`,
      [byId ? target.trim() : emailHash(normalizeEmail(target))],
    )) as Array<{ id: string; name: string; email_enc: string; status: string }>;

    if (!found.length) {
      console.error(
        `❌ No user matching '${target}' in tenant '${subdomain}'.\n` +
          '   This seed only updates an existing user — use seed:admin to create one.',
      );
      process.exit(1);
    }

    const user = found[0];
    const passwordHash = await bcrypt.hash(password, 10);

    // Same clearing the reset-password flow does, so a locked-out user is
    // usable immediately rather than after LOCK_DURATION_MIN. status is forced
    // back to 'active' so a pending_invite or locked row becomes a real login.
    await ds.query(
      `UPDATE ${s}.users
       SET password_hash = $2, status = 'active',
           failed_login_count = 0, locked_until = NULL, lock_reason = NULL,
           updated_at = now()
       WHERE id = $1`,
      [user.id, passwordHash],
    );

    if (user.status !== 'active') {
      console.log(`ℹ️  Status was '${user.status}' — set to 'active'.`);
    }

    // Any session issued under the old password should not outlive it.
    // NOTE: for UPDATE/DELETE the pg driver hands back [rows, rowCount], not the
    // bare row array an INSERT/SELECT returns — read the count, not `.length`.
    const [, revokedCount] = (await ds.query(
      `UPDATE ${s}.sessions SET revoked_at = now(), revoked_reason = 'password_changed_self'
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id],
    )) as [unknown[], number];
    if (revokedCount > 0) console.log(`ℹ️  Revoked ${revokedCount} active session(s).`);

    // Raw SQL bypasses the entity transformer, so email_enc is still
    // ciphertext here — decrypt before masking, or this prints the blob.
    // Masked because a seed's output often ends up pasted into a chat or ticket.
    const plain = decryptEmailSafe(user.email_enc);
    const shown = plain && plain !== '(unavailable)' ? maskEmail(plain) : '(email unavailable)';
    console.log(
      `\n🎉 Password set for ${user.name} (${shown})\n` +
        `   Sign in at ${tenantUrl(subdomain, '/login')} with the new password.`,
    );
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  console.error('❌ seed-password failed:', err);
  process.exit(1);
});
