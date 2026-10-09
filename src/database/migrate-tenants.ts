// src/database/migrate-tenants.ts
//
// Applies additive tenant-schema changes to EVERY existing tenant schema.
// New tenants already get them at provisioning (see tenant-migrations.ts);
// this brings existing tenants up to date. Idempotent (IF NOT EXISTS).
//
//   npm run db:migrate:tenants            # ts-node (local)
//   node dist/database/migrate-tenants.js # prod
//
// Resilient: tenant rows whose Postgres schema doesn't actually exist (stale /
// orphaned rows from a partial provision) are skipped with a warning rather
// than aborting the whole run. A genuine failure on an existing schema is
// collected and surfaced with a non-zero exit at the end.
import 'reflect-metadata';
import dataSource from './data-source';
import { PUBLIC_MIGRATIONS, TENANT_MIGRATIONS } from './tenant-migrations';

async function run(): Promise<void> {
  await dataSource.initialize();
  try {
    // Public (cross-tenant) changes first — run once.
    for (const mig of PUBLIC_MIGRATIONS) {
      await dataSource.query(mig.ddl);
      console.log(`  ✅ public: ${mig.name}`);
    }

    // Only tenants whose schema actually exists — JOIN against the live catalog.
    const tenants: Array<{ schema_name: string; subdomain: string }> =
      await dataSource.query(
        `SELECT t.schema_name, t.subdomain
         FROM public.tenants t
         JOIN information_schema.schemata s ON s.schema_name = t.schema_name
         WHERE t.deleted_at IS NULL
         ORDER BY t.created_at`,
      );

    // Surface orphaned rows (row exists, schema doesn't) as warnings.
    const orphans: Array<{ schema_name: string; subdomain: string }> =
      await dataSource.query(
        `SELECT t.schema_name, t.subdomain
         FROM public.tenants t
         LEFT JOIN information_schema.schemata s ON s.schema_name = t.schema_name
         WHERE t.deleted_at IS NULL AND s.schema_name IS NULL`,
      );
    for (const o of orphans) {
      console.warn(`  ⚠️  skip ${o.subdomain}: schema "${o.schema_name}" does not exist (stale tenant row)`);
    }

    console.log(`Migrating ${tenants.length} tenant schema(s).`);
    const failures: string[] = [];
    for (const t of tenants) {
      try {
        for (const mig of TENANT_MIGRATIONS) {
          await dataSource.query(mig.ddl(t.schema_name));
        }
        console.log(`  ✅ ${t.subdomain} (${t.schema_name})`);
      } catch (err) {
        failures.push(t.schema_name);
        console.error(`  ❌ ${t.subdomain} (${t.schema_name}): ${(err as Error).message}`);
      }
    }

    if (failures.length > 0) {
      throw new Error(`Tenant migration failed for: ${failures.join(', ')}`);
    }
    console.log('Done.');
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ tenant migration failed:', err.message ?? err);
  process.exit(1);
});
