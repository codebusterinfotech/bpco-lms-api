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
  await dataSource.initialize();
  try {
    const hash = await bcrypt.hash(PASSWORD, 10);
    // Lockout is cleared alongside the hash — a locked row rejects the new
    // password too, which looks like the seed simply didn't work.
    // The pg driver returns [rows, rowCount] for an UPDATE.
    const [, updated] = (await dataSource.query(
      `UPDATE ${SCHEMA}.users
          SET password_hash = $1, failed_login_count = 0, locked_until = NULL,
              updated_at = now()
        WHERE id = $2`,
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
