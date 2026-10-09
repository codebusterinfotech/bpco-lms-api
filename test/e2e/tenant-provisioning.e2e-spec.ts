// test/e2e/tenant-provisioning.e2e-spec.ts
//
// BP-1.1 / GL-11: a tenant created at runtime (the path the marketing signup
// will use) must get the complete, current schema straight away, identical
// to a tenant that has also been through migrate-tenants, and its public
// row must be complete (certificate prefix).
import { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { TenantProvisioningService } from '../../src/database/provisioning/tenant-provisioning.service';
import { TEST_TENANTS } from '../setup/test-env';
import { createTestApp } from './helpers';

/** Structure of a schema with the schema name itself removed, so two tenants can be compared. */
async function schemaShape(ds: DataSource, schema: string) {
  const strip = (v: string | null) => (v ?? '').split(schema).join('<schema>');
  const columns: Array<Record<string, string>> = await ds.query(
    `SELECT table_name, column_name, data_type, is_nullable, column_default
       FROM information_schema.columns WHERE table_schema = $1
      ORDER BY table_name, column_name`,
    [schema],
  );
  const indexes: Array<Record<string, string>> = await ds.query(
    `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = $1 ORDER BY tablename, indexname`,
    [schema],
  );
  const constraints: Array<Record<string, string>> = await ds.query(
    `SELECT c.conrelid::regclass::text AS tbl, c.conname, pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = $1 ORDER BY 1, 2`,
    [schema],
  );
  return {
    columns: columns.map((c) => `${c.table_name}.${c.column_name} ${c.data_type} ${c.is_nullable} ${strip(c.column_default)}`),
    indexes: indexes.map((i) => `${i.tablename}.${strip(i.indexname)} ${strip(i.indexdef)}`),
    constraints: constraints.map((c) => `${strip(c.tbl)}.${strip(c.conname)} ${strip(c.def)}`),
  };
}

describe('Runtime tenant provisioning', () => {
  let app: NestExpressApplication;
  let ds: DataSource;
  const fresh = { subdomain: 'freshco', email: 'admin@freshco.test' };

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
    await app.get(TenantProvisioningService).provision({
      subdomain: fresh.subdomain,
      name: 'Freshco Corp',
      kind: 'paid',
      authMode: 'both',
      firstAdminEmail: fresh.email,
      firstAdminName: 'Fresh Admin',
      firstAdminPasswordHash: await bcrypt.hash('Fresh@12345', 10),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('gives a new tenant exactly the same schema as a fully migrated tenant', async () => {
    const reference = await schemaShape(ds, `tenant_${TEST_TENANTS.main.subdomain}`);
    const created = await schemaShape(ds, `tenant_${fresh.subdomain}`);
    expect(created.columns).toEqual(reference.columns);
    expect(created.indexes).toEqual(reference.indexes);
    expect(created.constraints).toEqual(reference.constraints);
  });

  it('includes the objects that only migrations used to add (quiz flags, cached stats, progress fields)', async () => {
    const rows: Array<{ k: string }> = await ds.query(
      `SELECT table_name || '.' || column_name AS k FROM information_schema.columns
        WHERE table_schema = 'tenant_freshco'
          AND (table_name = 'quiz_attempt_flags'
               OR (table_name = 'quizzes' AND column_name IN ('cached_most_missed_question_id','cached_stats_last_recomputed_at'))
               OR (table_name = 'lesson_progress' AND column_name IN ('completion_method','external_link_opened_at')))`,
    );
    const keys = rows.map((r) => r.k);
    expect(keys.some((k) => k.startsWith('quiz_attempt_flags.'))).toBe(true);
    expect(keys).toEqual(
      expect.arrayContaining([
        'quizzes.cached_most_missed_question_id',
        'quizzes.cached_stats_last_recomputed_at',
        'lesson_progress.completion_method',
        'lesson_progress.external_link_opened_at',
      ]),
    );
  });

  it('sets the certificate prefix on the new tenant row', async () => {
    const [row] = await ds.query(`SELECT certificate_prefix FROM public.tenants WHERE subdomain = $1`, [fresh.subdomain]);
    expect(row.certificate_prefix).toBe('FRESHC');
  });
});
