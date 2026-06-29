// src/database/migrate-tenants.ts
//
// Applies additive tenant-schema changes to EVERY existing tenant schema.
// New tenants get these via the provisioning template; this brings already-
// provisioned tenants up to date. Idempotent (IF NOT EXISTS).
//
//   npm run db:migrate:tenants            # ts-node (local)
//   node dist/database/migrate-tenants.js # prod
import 'reflect-metadata';
import dataSource from './data-source';

// Each entry returns the DDL for a given schema. Keep additive + idempotent.
const TENANT_MIGRATIONS: Array<{ name: string; ddl: (schema: string) => string }> = [
  {
    name: 'm2-invite-tokens',
    ddl: (s) => `
      CREATE TABLE IF NOT EXISTS "${s}".invite_tokens (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES "${s}".users(id) ON DELETE CASCADE,
        token_hash VARCHAR(255) NOT NULL,
        token_lookup_hash VARCHAR(64) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        invalidated_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by UUID NOT NULL REFERENCES "${s}".users(id),
        CHECK (NOT (used_at IS NOT NULL AND invalidated_at IS NOT NULL))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_invite_tokens_lookup
        ON "${s}".invite_tokens(token_lookup_hash);
      CREATE INDEX IF NOT EXISTS idx_invite_tokens_user_active
        ON "${s}".invite_tokens(user_id) WHERE used_at IS NULL AND invalidated_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_invite_tokens_expires
        ON "${s}".invite_tokens(expires_at) WHERE used_at IS NULL AND invalidated_at IS NULL;
    `,
  },
];

async function run(): Promise<void> {
  await dataSource.initialize();
  try {
    const tenants: Array<{ schema_name: string; subdomain: string }> =
      await dataSource.query(
        `SELECT schema_name, subdomain FROM public.tenants WHERE deleted_at IS NULL ORDER BY created_at`,
      );
    console.log(`Found ${tenants.length} tenant schema(s).`);

    for (const t of tenants) {
      for (const mig of TENANT_MIGRATIONS) {
        await dataSource.query(mig.ddl(t.schema_name));
      }
      console.log(`  ✅ ${t.subdomain} (${t.schema_name})`);
    }
    console.log('Done.');
  } finally {
    await dataSource.destroy();
  }
}

run().catch((err) => {
  console.error('❌ tenant migration failed:', err);
  process.exit(1);
});
