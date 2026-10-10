// src/database/migrations/public/1810000000000-internal-workspaces.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-2.2 (DEC-12, DEC-16): workspaces created and deleted by the marketing API.
 * - order_id: the marketing order behind a workspace; unique, so a retried
 *   create never makes a second one.
 * - purge_after / purged_at / deleted_name: a deleted workspace is blocked at
 *   once and its data and files are dropped by a nightly job after 7 days
 *   (setting DELETED_PURGE_DAYS). After the purge the name is free again in the
 *   LMS (marketing keeps its own 90-day cooling-off, DEC-13).
 */
export class InternalWorkspaces1810000000000 implements MigrationInterface {
  name = 'InternalWorkspaces1810000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS order_id     VARCHAR(100),
        ADD COLUMN IF NOT EXISTS purge_after  TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS purged_at    TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS deleted_name VARCHAR(100)
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_order_id ON public.tenants (order_id) WHERE order_id IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_tenants_purge_due ON public.tenants (purge_after) WHERE purged_at IS NULL AND purge_after IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS public.idx_tenants_purge_due`);
    await queryRunner.query(`DROP INDEX IF EXISTS public.uq_tenants_order_id`);
    await queryRunner.query(`
      ALTER TABLE public.tenants
        DROP COLUMN IF EXISTS deleted_name,
        DROP COLUMN IF EXISTS purged_at,
        DROP COLUMN IF EXISTS purge_after,
        DROP COLUMN IF EXISTS order_id
    `);
  }
}
