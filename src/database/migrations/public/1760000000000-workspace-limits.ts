// src/database/migrations/public/1760000000000-workspace-limits.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-1.8 / DEC-6, DEC-7: limits and feature flags on the workspace itself.
 * Empty max_users / storage_gb = no limit; a missing feature flag = on.
 * users_warned_at / storage_warned_at: the 90% email was sent (reset below 90%).
 * Existing workspaces are filled from an active override, else their plan
 * (plans use 0 for "unlimited").
 */
export class WorkspaceLimits1760000000000 implements MigrationInterface {
  name = 'WorkspaceLimits1760000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS max_users         INT,
        ADD COLUMN IF NOT EXISTS storage_gb        INT,
        ADD COLUMN IF NOT EXISTS features          JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS users_warned_at   TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS storage_warned_at TIMESTAMPTZ
    `);
    await queryRunner.query(`
      UPDATE public.tenants t
         SET max_users  = COALESCE(t.max_users, NULLIF(bo.custom_max_users, 0), NULLIF(p.max_users, 0)),
             storage_gb = COALESCE(t.storage_gb, NULLIF(bo.custom_storage_gb, 0), NULLIF(p.storage_gb, 0))
        FROM public.tenants t2
        LEFT JOIN public.plans p ON p.id = t2.plan_id
        LEFT JOIN public.billing_overrides bo ON bo.tenant_id = t2.id AND bo.is_active = true
       WHERE t.id = t2.id
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.tenants
        DROP COLUMN IF EXISTS storage_warned_at,
        DROP COLUMN IF EXISTS users_warned_at,
        DROP COLUMN IF EXISTS features,
        DROP COLUMN IF EXISTS storage_gb,
        DROP COLUMN IF EXISTS max_users
    `);
  }
}
