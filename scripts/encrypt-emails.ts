// scripts/encrypt-emails.ts
//
// One-time (and idempotent) migration of every stored email address to the
// at-rest scheme in src/common/crypto/email-crypto.ts:
//
//   email  (plaintext)  ->  email_hash (HMAC look-up) + email_enc (AES-256-GCM)
//
// Run the DDL first so the new columns exist:
//   npm run db:migrate:tenants
//   npm run db:encrypt-emails              # backfill only, plaintext kept
//   npm run db:encrypt-emails -- --finalize  # backfill, then DROP the plaintext column
//
// Backfill is safe to re-run: it only touches rows whose email_hash is still NULL.
// --finalize is the irreversible step and refuses to run while any row is unmigrated.
import 'reflect-metadata';
import * as dotenv from 'dotenv';
dotenv.config();

import dataSource from '../src/database/data-source';
import { emailHash, encryptEmail, maskEmail } from '../src/common/crypto/email-crypto';

const FINALIZE = process.argv.includes('--finalize');
const BATCH = 500;

/** Backfill users/user_directory-shaped tables: plaintext `email` -> hash + ciphertext. */
async function backfillIdentityTable(table: string, label: string): Promise<number> {
  let migrated = 0;
  for (;;) {
    const rows: Array<{ id: string; email: string }> = await dataSource.query(
      `SELECT id, email FROM ${table} WHERE email_hash IS NULL AND email IS NOT NULL LIMIT ${BATCH}`,
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      await dataSource.query(`UPDATE ${table} SET email_hash = $1, email_enc = $2 WHERE id = $3`, [
        emailHash(row.email),
        encryptEmail(row.email),
        row.id,
      ]);
    }
    migrated += rows.length;
  }
  if (migrated) console.log(`     ${label}: ${migrated} row(s) encrypted`);
  return migrated;
}

/**
 * The failed-login log keeps no ciphertext — the attempted address is replaced
 * by its masked form, with email_hash for correlating repeated attempts.
 */
async function backfillFailedLogins(schema: string): Promise<number> {
  // OP71: the table was replaced by sign_in_events, which only ever gets masked addresses.
  const [{ exists }]: Array<{ exists: boolean }> = await dataSource.query(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [`"${schema}".failed_login_attempts`],
  );
  if (!exists) return 0;
  let migrated = 0;
  for (;;) {
    const rows: Array<{ id: string; email: string }> = await dataSource.query(
      `SELECT id, email FROM "${schema}".failed_login_attempts
       WHERE email_hash IS NULL AND email IS NOT NULL LIMIT ${BATCH}`,
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      await dataSource.query(
        `UPDATE "${schema}".failed_login_attempts SET email_hash = $1, email = $2 WHERE id = $3`,
        [emailHash(row.email), maskEmail(row.email), row.id],
      );
    }
    migrated += rows.length;
  }
  if (migrated) console.log(`     failed_login_attempts: ${migrated} row(s) masked`);
  return migrated;
}

/** True when the table still has a plaintext `email` column. */
async function hasPlaintextColumn(schema: string, table: string): Promise<boolean> {
  const rows = await dataSource.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = $1 AND table_name = $2 AND column_name = 'email'`,
    [schema, table],
  );
  return rows.length > 0;
}

/** Irreversible: enforce the new columns and drop the plaintext one. */
async function finalize(schema: string, table: string): Promise<void> {
  const qualified = `"${schema}".${table}`;
  const [{ count }] = await dataSource.query(
    `SELECT COUNT(*)::int AS count FROM ${qualified} WHERE email_hash IS NULL`,
  );
  if (count > 0) {
    throw new Error(`${qualified}: ${count} row(s) still unmigrated — backfill before finalising.`);
  }
  await dataSource.query(`
    ALTER TABLE ${qualified} ALTER COLUMN email_enc  SET NOT NULL;
    ALTER TABLE ${qualified} ALTER COLUMN email_hash SET NOT NULL;
    ALTER TABLE ${qualified} DROP COLUMN IF EXISTS email;
  `);
  console.log(`     ${qualified}: plaintext email column dropped`);
}

async function run(): Promise<void> {
  await dataSource.initialize();
  try {
    console.log(FINALIZE ? 'Encrypting emails (with finalise).' : 'Encrypting emails (backfill only).');

    // 1. Cross-tenant directory.
    console.log('  public.user_directory');
    if (await hasPlaintextColumn('public', 'user_directory')) {
      await backfillIdentityTable('public.user_directory', 'user_directory');
      if (FINALIZE) await finalize('public', 'user_directory');
    } else {
      console.log('     already finalised — skipped');
    }

    // 2. Every live tenant schema.
    const tenants: Array<{ schema_name: string; subdomain: string }> = await dataSource.query(
      `SELECT t.schema_name, t.subdomain
       FROM public.tenants t
       JOIN information_schema.schemata s ON s.schema_name = t.schema_name
       WHERE t.deleted_at IS NULL
       ORDER BY t.created_at`,
    );
    const failures: string[] = [];
    for (const t of tenants) {
      console.log(`  ${t.subdomain} (${t.schema_name})`);
      try {
        await backfillFailedLogins(t.schema_name);
        if (await hasPlaintextColumn(t.schema_name, 'users')) {
          await backfillIdentityTable(`"${t.schema_name}".users`, 'users');
          if (FINALIZE) await finalize(t.schema_name, 'users');
        } else {
          console.log('     users: already finalised — skipped');
        }
      } catch (err) {
        failures.push(t.schema_name);
        console.error(`     ❌ ${(err as Error).message}`);
      }
    }

    if (failures.length > 0) {
      throw new Error(`Email encryption failed for: ${failures.join(', ')}`);
    }
    console.log(
      FINALIZE
        ? 'Done. Plaintext emails are gone — keep EMAIL_ENCRYPTION_KEY / EMAIL_HASH_KEY safe.'
        : 'Done. Re-run with --finalize once the app is deployed and healthy.',
    );
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ email encryption failed:', err.message ?? err);
  process.exit(1);
});
