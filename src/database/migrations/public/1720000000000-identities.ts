// src/database/migrations/public/1720000000000-identities.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-1.2 / DEC-23: one login per person.
 *
 *   public.identities                      one row per person (email): password,
 *                                          2FA, lockout, status
 *   public.identity_logins                 linked sign-in methods (google now;
 *                                          saml / oidc later, optionally per tenant)
 *   public.identity_password_reset_tokens  one reset works for every workspace
 *   public.user_directory.identity_id      membership → identity
 *
 * Tenant users get their identity_id via the tenant migration 'identity-link'
 * (tenant-migrations.ts), which also backfills existing data.
 */
export class Identities1720000000000 implements MigrationInterface {
  name = 'Identities1720000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.identities (
        id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        email_hash            CHAR(64) NOT NULL UNIQUE,
        email_enc             TEXT NOT NULL,
        password_hash         VARCHAR(255),
        password_changed_at   TIMESTAMPTZ,
        must_change_password  BOOLEAN NOT NULL DEFAULT FALSE,
        totp_secret_enc       TEXT,
        totp_enabled_at       TIMESTAMPTZ,
        totp_recovery_codes   JSONB,
        totp_last_step        BIGINT,
        failed_login_count    INT NOT NULL DEFAULT 0,
        last_failed_login_at  TIMESTAMPTZ,
        locked_until          TIMESTAMPTZ,
        status                VARCHAR(20) NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active','disabled')),
        last_login_at         TIMESTAMPTZ,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.identity_logins (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        identity_id   UUID NOT NULL REFERENCES public.identities(id) ON DELETE CASCADE,
        provider      VARCHAR(30) NOT NULL,
        subject       VARCHAR(255) NOT NULL,
        tenant_id     UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_used_at  TIMESTAMPTZ
      )
    `);
    // NULL tenant_id = valid in every workspace (e.g. Google); set = that workspace only (company SSO).
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_identity_logins_provider_subject
        ON public.identity_logins (provider, COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), subject)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_identity_logins_identity ON public.identity_logins (identity_id)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.identity_password_reset_tokens (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        identity_id  UUID NOT NULL REFERENCES public.identities(id) ON DELETE CASCADE,
        token_hash   VARCHAR(255) NOT NULL UNIQUE,
        expires_at   TIMESTAMPTZ NOT NULL,
        used_at      TIMESTAMPTZ,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      ALTER TABLE public.user_directory
        ADD COLUMN IF NOT EXISTS identity_id UUID REFERENCES public.identities(id) ON DELETE CASCADE
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_directory_identity_tenant
        ON public.user_directory (identity_id, tenant_id) WHERE identity_id IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS public.idx_user_directory_identity_tenant`);
    await queryRunner.query(`ALTER TABLE public.user_directory DROP COLUMN IF EXISTS identity_id`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.identity_password_reset_tokens`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.identity_logins`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.identities`);
  }
}
