// src/database/migrations/public/1730000000000-two-factor-rules.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-1.5 / DEC-24: two-factor rules.
 *
 *   identities.totp_reset_*          self-serve "lost phone + lost codes" reset,
 *                                    completed after a waiting period
 *   public.identity_trusted_devices  "Trust this device" tokens (per workspace
 *                                    host, via a host-only cookie)
 *
 * The per-workspace "require 2FA for admins" switch is the tenant migration
 * 'require-admin-2fa' (tenant_settings.require_admin_2fa).
 */
export class TwoFactorRules1730000000000 implements MigrationInterface {
  name = 'TwoFactorRules1730000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.identities
        ADD COLUMN IF NOT EXISTS totp_reset_requested_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS totp_reset_at           TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS totp_reset_cancel_hash  VARCHAR(64)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_identities_totp_reset_due
        ON public.identities (totp_reset_at) WHERE totp_reset_at IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.identity_trusted_devices (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        identity_id   UUID NOT NULL REFERENCES public.identities(id) ON DELETE CASCADE,
        tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        token_hash    CHAR(64) NOT NULL UNIQUE,
        user_agent    TEXT,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at    TIMESTAMPTZ NOT NULL,
        last_used_at  TIMESTAMPTZ,
        revoked_at    TIMESTAMPTZ
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_identity_trusted_devices_identity
        ON public.identity_trusted_devices (identity_id) WHERE revoked_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.identity_trusted_devices`);
    await queryRunner.query(`DROP INDEX IF EXISTS public.idx_identities_totp_reset_due`);
    await queryRunner.query(`
      ALTER TABLE public.identities
        DROP COLUMN IF EXISTS totp_reset_cancel_hash,
        DROP COLUMN IF EXISTS totp_reset_at,
        DROP COLUMN IF EXISTS totp_reset_requested_at
    `);
  }
}
