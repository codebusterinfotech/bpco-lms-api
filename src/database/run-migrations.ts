// src/database/run-migrations.ts
//
// Compiled migration runner — runs pending public-schema migrations using the
// shared DataSource. Lets the live server apply migrations with production deps
// only (no ts-node / typeorm CLI needed):
//
//   node dist/database/run-migrations.js
//
// Locally (ts-node):  npm run db:migrate
import 'reflect-metadata';
import dataSource from './data-source';

async function run(): Promise<void> {
  await dataSource.initialize();
  try {
    const applied = await dataSource.runMigrations();
    if (applied.length === 0) {
      console.log('ℹ️  No pending migrations.');
    } else {
      console.log(
        `✅ Applied ${applied.length} migration(s): ${applied
          .map((m) => m.name)
          .join(', ')}`,
      );
    }
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ migration run failed:', err);
  process.exit(1);
});
