// src/database/migrations/public/1790000000000-sync-system-names.ts
import { MigrationInterface, QueryRunner } from 'typeorm';
import { SYSTEM_NAMES } from '../../../common/workspace-names';

/**
 * DEC-32: adds System names that are in code but not yet in the table
 * (manage, owner, owners). Idempotent; safe to copy for future additions.
 */
export class SyncSystemNames1790000000000 implements MigrationInterface {
  name = 'SyncSystemNames1790000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const n of SYSTEM_NAMES) {
      await queryRunner.query(
        `INSERT INTO public.reserved_names (name, name_group, match_anywhere) VALUES ($1, 'system', false)
         ON CONFLICT (name) DO NOTHING`,
        [n],
      );
    }
  }

  public async down(): Promise<void> {
    // Nothing to undo safely (names may have been used to block workspaces).
  }
}
