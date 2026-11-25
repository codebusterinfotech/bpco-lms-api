// src/database/migrations/public/1934000000000-drop-unused-signup-tables.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * OP102 part a (user 2026-11-25): five public tables from the first schema were never used and
 * would only ever hold plain emails, IPs or super admin sign-ins: demo_signups, sandbox_signups,
 * subdomain_reservations, super_admins and super_admin_sessions (which needs super_admins).
 * No code reads or writes them (searched in every repo and script). They stay in
 * sql/public-schema.sql, which builds a fresh database; this migration removes them after.
 *
 * Safety: nothing is removed unless all five tables and the three columns that point at
 * super_admins (platform_settings.updated_by, system_config.updated_by,
 * platform_audit_logs.super_admin_id) are empty. Tables are dropped without CASCADE, so any
 * other dependency on a server makes the migration fail and roll back instead of removing more.
 * The three columns stay (empty); only their link to super_admins goes.
 */
const TABLES = ['super_admin_sessions', 'super_admins', 'demo_signups', 'sandbox_signups', 'subdomain_reservations'];
const LINKS: Array<[table: string, column: string]> = [
  ['platform_settings', 'updated_by'],
  ['system_config', 'updated_by'],
  ['platform_audit_logs', 'super_admin_id'],
];

export class DropUnusedSignupTables1934000000000 implements MigrationInterface {
  name = 'DropUnusedSignupTables1934000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = async (table: string) =>
      (await queryRunner.query(`SELECT to_regclass($1) AS t`, [`public.${table}`]))[0].t !== null;

    // 1. Refuse if anything is stored.
    const notEmpty: string[] = [];
    for (const table of TABLES) {
      if (!(await exists(table))) continue;
      const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM public."${table}"`);
      if (n > 0) notEmpty.push(`${table} (${n} rows)`);
    }
    for (const [table, column] of LINKS) {
      if (!(await exists(table))) continue;
      const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM public."${table}" WHERE "${column}" IS NOT NULL`);
      if (n > 0) notEmpty.push(`${table}.${column} (${n} rows)`);
    }
    if (notEmpty.length) {
      throw new Error(`Unused tables are not empty, nothing removed: ${notEmpty.join(', ')}. Check what wrote them before running this migration.`);
    }

    // 2. Remove the three links to super_admins (found by what they point at, so a different name does not matter).
    if (await exists('super_admins')) {
      for (const [table, column] of LINKS) {
        const rows: Array<{ conname: string }> = await queryRunner.query(
          `SELECT c.conname FROM pg_constraint c
             JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
            WHERE c.contype = 'f' AND c.confrelid = 'public.super_admins'::regclass
              AND c.conrelid = $1::regclass AND a.attname = $2`,
          [`public.${table}`, column],
        );
        for (const { conname } of rows) {
          await queryRunner.query(`ALTER TABLE public."${table}" DROP CONSTRAINT "${conname}"`);
        }
      }
    }

    // 3. Remove the tables (sessions before super_admins), without CASCADE.
    for (const table of TABLES) await queryRunner.query(`DROP TABLE IF EXISTS public."${table}"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // As in sql/public-schema.sql.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.subdomain_reservations (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        subdomain    VARCHAR(100) UNIQUE NOT NULL,
        email        VARCHAR(255) NOT NULL,
        expires_at   TIMESTAMPTZ NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_subdomain_reservations_expires ON public.subdomain_reservations(expires_at)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.super_admins (
        id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name                 VARCHAR(255) NOT NULL,
        email                VARCHAR(255) UNIQUE NOT NULL,
        password_hash        VARCHAR(255) NOT NULL,
        status               VARCHAR(20) NOT NULL DEFAULT 'active'
                             CHECK (status IN ('active','locked','deactivated')),
        failed_login_count   INT NOT NULL DEFAULT 0,
        locked_until         TIMESTAMPTZ,
        last_login_at        TIMESTAMPTZ,
        ip_allowlist         JSONB DEFAULT '[]'::jsonb,
        created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.super_admin_sessions (
        id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        super_admin_id      UUID NOT NULL REFERENCES public.super_admins(id) ON DELETE CASCADE,
        access_token_jti    VARCHAR(64) UNIQUE NOT NULL,
        refresh_token_hash  VARCHAR(255) UNIQUE NOT NULL,
        ip_address          INET NOT NULL,
        user_agent          TEXT,
        created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_active_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at          TIMESTAMPTZ NOT NULL,
        revoked_at          TIMESTAMPTZ
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_sa_sessions_admin ON public.super_admin_sessions(super_admin_id) WHERE revoked_at IS NULL`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_sa_sessions_jti ON public.super_admin_sessions(access_token_jti) WHERE revoked_at IS NULL`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.demo_signups (
        id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        email           VARCHAR(255) NOT NULL,
        ip_address      INET NOT NULL,
        user_agent      TEXT,
        demo_tenant_id  UUID REFERENCES public.tenants(id),
        demo_user_id    UUID,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at      TIMESTAMPTZ NOT NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_demo_signups_email ON public.demo_signups(email)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_demo_signups_ip_date ON public.demo_signups(ip_address, created_at)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_demo_signups_expires ON public.demo_signups(expires_at)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.sandbox_signups (
        id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        email              VARCHAR(255) NOT NULL,
        email_verified     BOOLEAN NOT NULL DEFAULT false,
        verification_token VARCHAR(255),
        ip_address         INET NOT NULL,
        user_agent         TEXT,
        sandbox_tenant_id  UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
        verified_at        TIMESTAMPTZ
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_sandbox_signups_email ON public.sandbox_signups(email)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_sandbox_signups_ip_date ON public.sandbox_signups(ip_address, created_at)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_sandbox_signups_verif_tok ON public.sandbox_signups(verification_token) WHERE verification_token IS NOT NULL`);

    await queryRunner.query(`ALTER TABLE public.platform_settings ADD CONSTRAINT platform_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.super_admins(id)`);
    await queryRunner.query(`ALTER TABLE public.system_config ADD CONSTRAINT system_config_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.super_admins(id)`);
    await queryRunner.query(`ALTER TABLE public.platform_audit_logs ADD CONSTRAINT platform_audit_logs_super_admin_id_fkey FOREIGN KEY (super_admin_id) REFERENCES public.super_admins(id)`);
  }
}
