// src/database/seeds/run-initial-seeds.ts
// Run with: npm run seed:initial
// Loads the canonical Part 4 seed data (platform settings, system config, plans,
// notification event types + templates) into the public schema.
import 'reflect-metadata';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

dotenv.config();

// Imported after dotenv so the DataSource sees env vars.
import dataSource from '../data-source';

async function run(): Promise<void> {
  await dataSource.initialize();
  try {
    const sql = fs.readFileSync(
      path.join(process.cwd(), 'sql', 'seeds.sql'),
      'utf-8',
    );
    await dataSource.query(sql);
    console.log('✅ Initial seeds applied (plans, notification catalog, config).');
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
