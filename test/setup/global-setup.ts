// test/setup/global-setup.ts
//
// Runs once before the e2e suite. Rebuilds a fresh test database with the same
// steps a real environment uses:
//   1. drop + create elevity_hub_test (never touches the dev database)
//   2. public-schema migrations      (src/database/run-migrations.ts)
//   3. initial seeds                 (src/database/seeds/run-initial-seeds.ts)
//   4. two tenants + admins          (scripts/create-tenant.ts)
//   5. tenant migrations             (src/database/migrate-tenants.ts)
import 'dotenv/config';
import { execSync } from 'child_process';
import { realpathSync } from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { TEST_DB_NAME, TEST_ENV, TEST_TENANTS } from './test-env';

/**
 * OP90: the API folder with its real drive-letter case. A shell can hand a lowercase
 * `e:\` cwd (Git Bash); the scripts then import entities as `e:\...` while TypeORM's
 * entity glob finds `E:\...`, Node loads two copies of each entity class and
 * TypeORM answers "No metadata for Identity". Run every script from the real path.
 */
const API_ROOT = realpathSync.native(path.resolve(__dirname, '..', '..'));

function runScript(file: string, args: string[] = []): void {
  execSync(`node -r ts-node/register ${file} ${args.join(' ')}`, {
    cwd: API_ROOT,
    stdio: 'pipe',
    env: { ...process.env, ...TEST_ENV, TS_NODE_TRANSPILE_ONLY: 'true' },
  });
}

export default async function globalSetup(): Promise<void> {
  // Hard guard: this setup drops a database. Only ever a *_test one.
  if (!TEST_DB_NAME.endsWith('_test')) {
    throw new Error(`Refusing to reset non-test database "${TEST_DB_NAME}"`);
  }

  // SEC93 (L10): the tests drop and create a database, so only ever on this machine (local or the CI service).
  const host = (process.env.DATABASE_HOST || 'localhost').toLowerCase();
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error(`Refusing to run the e2e setup against DATABASE_HOST=${host}: only a local database is allowed`);
  }

  const admin = new Client({
    host: process.env.DATABASE_HOST,
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: 'postgres',
  });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${TEST_DB_NAME}"`);
  } finally {
    await admin.end();
  }

  runScript('src/database/run-migrations.ts');
  runScript('src/database/seeds/run-initial-seeds.ts');
  for (const t of Object.values(TEST_TENANTS)) {
    runScript('scripts/create-tenant.ts', [t.subdomain, t.email, t.password]);
  }
  runScript('src/database/migrate-tenants.ts');
}
