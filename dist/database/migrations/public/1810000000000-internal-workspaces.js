"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InternalWorkspaces1810000000000 = void 0;
class InternalWorkspaces1810000000000 {
    name = 'InternalWorkspaces1810000000000';
    async up(queryRunner) {
        await queryRunner.query(`
      ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS order_id     VARCHAR(100),
        ADD COLUMN IF NOT EXISTS purge_after  TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS purged_at    TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS deleted_name VARCHAR(100)
    `);
        await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_order_id ON public.tenants (order_id) WHERE order_id IS NOT NULL`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenants_purge_due ON public.tenants (purge_after) WHERE purged_at IS NULL AND purge_after IS NOT NULL`);
    }
    async down(queryRunner) {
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
exports.InternalWorkspaces1810000000000 = InternalWorkspaces1810000000000;
//# sourceMappingURL=1810000000000-internal-workspaces.js.map