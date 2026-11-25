import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { DropUnusedSignupTables1934000000000 } from '../../src/database/migrations/public/1934000000000-drop-unused-signup-tables';
import { createTestApp } from './helpers';

// OP102 part a (user 2026-11-25): five unused public tables that could only hold plain emails,
// IPs or super admin sign-ins are removed after the first schema builds them; the three columns
// that pointed at super_admins stay, without the link. The migration refuses if anything is stored.
const GONE = ['demo_signups', 'sandbox_signups', 'subdomain_reservations', 'super_admins', 'super_admin_sessions'];

describe('Unused public tables removed (OP102 part a)', () => {
  let app: NestExpressApplication;
  let ds: DataSource;

  beforeAll(async () => {
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  it('after all migrations the five tables are gone and nothing links to super_admins; the three columns stay', async () => {
    for (const t of GONE) {
      expect((await ds.query(`SELECT to_regclass($1) AS t`, [`public.${t}`]))[0].t).toBeNull();
    }
    const cols = await ds.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND (table_name, column_name) IN
          (('platform_settings','updated_by'), ('system_config','updated_by'), ('platform_audit_logs','super_admin_id'))`,
    );
    expect(cols).toHaveLength(3);
  });

  it('the migration refuses and removes nothing when one of the tables holds a row', async () => {
    const qr = ds.createQueryRunner();
    await qr.startTransaction();
    try {
      await qr.query(`CREATE TABLE public.demo_signups (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), email VARCHAR(255) NOT NULL)`);
      await qr.query(`INSERT INTO public.demo_signups (email) VALUES ('someone@example.in')`);
      await expect(new DropUnusedSignupTables1934000000000().up(qr)).rejects.toThrow(/not empty, nothing removed: demo_signups \(1 rows\)/);
      expect((await qr.query(`SELECT count(*)::int AS n FROM public.demo_signups`))[0].n).toBe(1);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  });

  it('the migration refuses when a column that pointed at super_admins has a value', async () => {
    const qr = ds.createQueryRunner();
    await qr.startTransaction();
    try {
      await qr.query(`INSERT INTO public.platform_audit_logs (action, entity_type, super_admin_id) VALUES ('op102.test', 'test', uuid_generate_v4())`);
      await expect(new DropUnusedSignupTables1934000000000().up(qr)).rejects.toThrow(/platform_audit_logs\.super_admin_id \(1 rows\)/);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  });

  it('down puts the tables and links back, and up removes them again', async () => {
    const qr = ds.createQueryRunner();
    await qr.startTransaction();
    try {
      const m = new DropUnusedSignupTables1934000000000();
      await m.down(qr);
      for (const t of GONE) expect((await qr.query(`SELECT to_regclass($1) AS t`, [`public.${t}`]))[0].t).not.toBeNull();
      const links = await qr.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.super_admins'::regclass`);
      expect(links[0].n).toBe(4); // sessions + the three columns
      await m.up(qr);
      for (const t of GONE) expect((await qr.query(`SELECT to_regclass($1) AS t`, [`public.${t}`]))[0].t).toBeNull();
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  });
});
