// src/database/seeds/seed-password.ts
//
// Dev helper — sets one user's password.
//
//   npm run seed:password
//   node dist/database/seeds/seed-password.js     (on a server, no ts-node)
//
// Writes the bcrypt hash directly, which is the point: doing this by hand in
// psql usually breaks, because the hash contains `$` and the shell eats it.
import 'reflect-metadata';
import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import dataSource from '../data-source';

const SCHEMA = 'tenant_demo';
const USER_ID = '54d6c194-b7b5-4943-9d17-97389514a5c2';
const PASSWORD = '123456';

async function run(): Promise<void> {
  // SEC93 (L9): a dev helper with a fixed password; never on production.
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ seed-password is a dev helper and refuses to run when NODE_ENV=production.');
    process.exitCode = 1;
    return;
  }
  await dataSource.initialize();
  try {
    const hash = await bcrypt.hash(PASSWORD, 10);
    // The password lives on the person's identity (DEC-23). Lockout is cleared
    // alongside the hash — a locked login rejects the new password too, which
    // looks like the seed simply didn't work.
    // The pg driver returns [rows, rowCount] for an UPDATE.
    const [, updated] = (await dataSource.query(
      `UPDATE public.identities i
          SET password_hash = $1, password_changed_at = now(), failed_login_count = 0,
              locked_until = NULL, updated_at = now()
         FROM ${SCHEMA}.users u
        WHERE u.id = $2 AND i.id = u.identity_id`,
      [hash, USER_ID],
    )) as [unknown[], number];

    console.log(
      updated
        ? `✅ Password set to '${PASSWORD}' for ${USER_ID}`
        : `❌ No user ${USER_ID} in ${SCHEMA}`,
    );
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ seed-password failed:', err.message);
  process.exit(1);
});
