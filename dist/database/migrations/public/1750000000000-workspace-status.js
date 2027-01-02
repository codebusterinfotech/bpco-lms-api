"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspaceStatus1750000000000 = void 0;
class WorkspaceStatus1750000000000 {
    name = 'WorkspaceStatus1750000000000';
    async up(queryRunner) {
        await queryRunner.query(`
      ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS grace_ends_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS paused_at     TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS pause_reason  VARCHAR(20)
    `);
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
    async down(queryRunner) {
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
exports.WorkspaceStatus1750000000000 = WorkspaceStatus1750000000000;
//# sourceMappingURL=1750000000000-workspace-status.js.map