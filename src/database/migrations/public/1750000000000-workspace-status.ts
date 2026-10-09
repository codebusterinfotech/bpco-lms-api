// src/database/migrations/public/1750000000000-workspace-status.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-1.7 / DEC-3, DEC-16: workspace statuses trial | active | grace | paused |
 * suspended | deleted (old read_only is read as paused), plus the dates the
 * banners and the "Workspace paused" page show.
 */
export class WorkspaceStatus1750000000000 implements MigrationInterface {
  name = 'WorkspaceStatus1750000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS grace_ends_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS paused_at     TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS pause_reason  VARCHAR(20)
    `);
    // The original inline CHECK only allowed active / read_only / suspended / deleted.
    await queryRunner.query(`ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_status_check`);
    await queryRunner.query(`
      ALTER TABLE public.tenants ADD CONSTRAINT tenants_status_check
        CHECK (status IN ('trial','active','grace','paused','read_only','suspended','deleted'))
    `);
    await queryRunner.query(`
      ALTER TABLE public.tenants ADD CONSTRAINT tenants_pause_reason_check
        CHECK (pause_reason IS NULL OR pause_reason IN ('trial_ended','payment_due','cancelled','refunded'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_pause_reason_check`);
    await queryRunner.query(`ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_status_check`);
    await queryRunner.query(`
      ALTER TABLE public.tenants ADD CONSTRAINT tenants_status_check
        CHECK (status IN ('active','read_only','suspended','deleted'))
    `);
    await queryRunner.query(`
      ALTER TABLE public.tenants
        DROP COLUMN IF EXISTS pause_reason,
        DROP COLUMN IF EXISTS paused_at,
        DROP COLUMN IF EXISTS grace_ends_at,
        DROP COLUMN IF EXISTS trial_ends_at
    `);
  }
}
