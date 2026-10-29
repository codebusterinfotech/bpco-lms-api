// src/database/migrations/public/1860000000000-reserve-extra-names.ts
import { MigrationInterface, QueryRunner } from 'typeorm';
import { EXTRA_RESERVED_NAMES } from '../../../common/workspace-names';

const NOTE = 'demo / platform word (2026-10-30)';

/**
 * User 2026-10-30 (DEC-44, exact names): demo, sample, platform, money, sign-in and
 * infra words may not be taken by new workspaces. Stored as System rows only (not in
 * SYSTEM_NAMES, which the tenant middleware treats as non-workspace hosts), so
 * existing workspaces with such a name keep working. Idempotent.
 */
export class ReserveExtraNames1860000000000 implements MigrationInterface {
  name = 'ReserveExtraNames1860000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const n of EXTRA_RESERVED_NAMES) {
      await queryRunner.query(
        `INSERT INTO public.reserved_names (name, name_group, match_anywhere, note) VALUES ($1, 'system', false, $2)
         ON CONFLICT (name) DO NOTHING`,
        [n, NOTE],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Only the rows this migration added (same note, still added by the seed).
    await queryRunner.query(`DELETE FROM public.reserved_names WHERE note = $1 AND added_by = 'seed'`, [NOTE]);
  }
}
