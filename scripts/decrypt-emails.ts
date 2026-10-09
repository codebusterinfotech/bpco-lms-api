// scripts/decrypt-emails.ts
//
// Read-only companion to encrypt-emails.ts: prints the plaintext address behind
// every stored email_enc, so you can tell who a row belongs to without adding a
// plaintext column back.
//
//   npm run db:decrypt-emails                        # every tenant + user_directory
//   npm run db:decrypt-emails -- acme                # one tenant, by subdomain
//   npm run db:decrypt-emails -- --email=a@b.com     # who is this? (looked up by hash)
//   npm run db:decrypt-emails -- acme --locked       # only accounts that are locked out
//   npm run db:decrypt-emails -- --json              # machine-readable
//
// This script NEVER writes. It needs the same EMAIL_ENCRYPTION_KEY / EMAIL_HASH_KEY
// the rows were written under — a row from a rotated key prints '(unavailable)'
// rather than failing the run.
//
// NOTE ON PASSWORDS: password_hash is bcrypt — a one-way hash, not ciphertext.
// There is no script that can decrypt it, here or anywhere. To get into an
// account you reset the password; see the footer this script prints.
import 'reflect-metadata';
import * as dotenv from 'dotenv';
dotenv.config();

import dataSource from '../src/database/data-source';
import { decryptEmailSafe, emailHash } from '../src/common/crypto/email-crypto';

const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const LOCKED_ONLY = args.includes('--locked');
const emailArg = args.find((a) => a.startsWith('--email='))?.slice('--email='.length);
// First bare (non-flag) argument is a tenant subdomain filter.
const subdomainArg = args.find((a) => !a.startsWith('--'));

type Row = {
  tenant: string;
  id: string;
  name: string | null;
  email: string;
  roles: string | null;
  status: string;
  failed_login_count: number | null;
  locked_until: Date | null;
  lock_reason: string | null;
};

/** Live tenant schemas, optionally narrowed to one subdomain. */
async function tenants(): Promise<Array<{ schema_name: string; subdomain: string }>> {
  const params: unknown[] = [];
  let where = 't.deleted_at IS NULL';
  if (subdomainArg) {
    params.push(subdomainArg);
    where += ` AND t.subdomain = $${params.length}`;
  }
  return dataSource.query(
    `SELECT t.schema_name, t.subdomain
     FROM public.tenants t
     JOIN information_schema.schemata s ON s.schema_name = t.schema_name
     WHERE ${where}
     ORDER BY t.created_at`,
    params,
  );
}

async function usersIn(schema: string, subdomain: string): Promise<Row[]> {
  const params: unknown[] = [];
  const clauses: string[] = [];
  // email_enc is non-deterministic, so an address is matched by its HMAC only.
  if (emailArg) {
    params.push(emailHash(emailArg));
    clauses.push(`u.email_hash = $${params.length}`);
  }
  if (LOCKED_ONLY) {
    clauses.push(`(i.locked_until > now() OR u.status = 'locked')`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = await dataSource.query(
    // Lockout lives on the person's login (public.identities) since BP-1.2 / BP-1.12.
    `SELECT u.id, u.name, u.email_enc, u.status, i.failed_login_count,
            i.locked_until,
            CASE WHEN u.status = 'locked' THEN 'admin_locked'
                 WHEN i.locked_until > now() THEN 'failed_logins' END AS lock_reason,
            (SELECT string_agg(ur.role, ',' ORDER BY ur.role)
               FROM "${schema}".user_roles ur WHERE ur.user_id = u.id) AS roles
     FROM "${schema}".users u
     LEFT JOIN public.identities i ON i.id = u.identity_id
     ${where}
     ORDER BY u.created_at`,
    params,
  );

  return rows.map((r: Record<string, unknown>) => ({
    tenant: subdomain,
    id: r.id as string,
    name: r.name as string | null,
    email: decryptEmailSafe(r.email_enc as string | null),
    roles: r.roles as string | null,
    status: r.status as string,
    failed_login_count: r.failed_login_count as number | null,
    locked_until: r.locked_until as Date | null,
    lock_reason: r.lock_reason as string | null,
  }));
}

/** public.user_directory — the cross-tenant lookup table. */
async function directory(): Promise<Array<{ email: string; tenant_id: string; status: string }>> {
  const params: unknown[] = [];
  let where = '';
  if (emailArg) {
    params.push(emailHash(emailArg));
    where = `WHERE email_hash = $1`;
  }
  const rows = await dataSource.query(
    `SELECT email_enc, tenant_id, status FROM public.user_directory ${where} ORDER BY created_at`,
    params,
  );
  return rows.map((r: Record<string, unknown>) => ({
    email: decryptEmailSafe(r.email_enc as string | null),
    tenant_id: r.tenant_id as string,
    status: r.status as string,
  }));
}

function printTable(rows: Row[]): void {
  if (rows.length === 0) {
    console.log('  (no matching users)');
    return;
  }
  for (const r of rows) {
    const lock =
      r.locked_until && r.locked_until > new Date()
        ? `  🔒 locked until ${r.locked_until.toISOString()} (${r.lock_reason ?? 'unknown'}, ${r.failed_login_count ?? 0} failed)`
        : '';
    console.log(`  ${r.email.padEnd(34)} ${(r.name ?? '—').padEnd(22)} ${(r.roles ?? '—').padEnd(28)} ${r.status}${lock}`);
    console.log(`    id: ${r.id}`);
  }
}

async function run(): Promise<void> {
  await dataSource.initialize();
  try {
    const list = await tenants();
    if (list.length === 0) {
      throw new Error(
        subdomainArg ? `No live tenant with subdomain '${subdomainArg}'.` : 'No live tenants found.',
      );
    }

    const all: Row[] = [];
    for (const t of list) {
      const rows = await usersIn(t.schema_name, t.subdomain);
      all.push(...rows);
      if (!JSON_OUT) {
        console.log(`\n${t.subdomain} (${t.schema_name})`);
        printTable(rows);
      }
    }

    // The directory is global, so only show it on an unfiltered or --email run.
    const dir = subdomainArg ? [] : await directory();
    if (JSON_OUT) {
      console.log(JSON.stringify({ users: all, user_directory: dir }, null, 2));
    } else {
      if (dir.length > 0) {
        console.log('\npublic.user_directory');
        for (const d of dir) console.log(`  ${d.email.padEnd(34)} ${d.status.padEnd(16)} tenant ${d.tenant_id}`);
      }
      console.log(
        '\nPasswords are bcrypt hashes — they cannot be decrypted. To get into an account,\n' +
          'send a password reset (that also clears any lockout), or re-seed it:\n' +
          '  SEED_ADMIN_EMAIL=… SEED_ADMIN_PASSWORD=… npm run seed:admin -- <subdomain>',
      );
    }
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ decrypt failed:', err.message ?? err);
  process.exit(1);
});
