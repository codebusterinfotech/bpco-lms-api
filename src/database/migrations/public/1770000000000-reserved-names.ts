// src/database/migrations/public/1770000000000-reserved-names.ts
import { MigrationInterface, QueryRunner } from 'typeorm';
import { ABUSE_BRANDS, BRAND_NAMES, OFFENSIVE_WORDS, SYSTEM_NAMES } from '../../../common/workspace-names';

/**
 * BP-1.9 / DEC-14: the reserved workspace names, in one place, in 3 groups.
 * match_anywhere: offensive words also blocked inside a longer name (Q1 a).
 * Seeded from common/workspace-names (idempotent); the super admin can add
 * brand / abuse words later.
 */
export class ReservedNames1770000000000 implements MigrationInterface {
  name = 'ReservedNames1770000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.reserved_names (
        name            VARCHAR(30) PRIMARY KEY,
        name_group      VARCHAR(10) NOT NULL CHECK (name_group IN ('system','brand','abuse')),
        match_anywhere  BOOLEAN NOT NULL DEFAULT false,
        note            TEXT,
        added_by        VARCHAR(100) NOT NULL DEFAULT 'seed',
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const rows: Array<[string, string, boolean, string | null]> = [
      ...SYSTEM_NAMES.map((n) => [n, 'system', false, null] as [string, string, boolean, null]),
      ...BRAND_NAMES.map((n) => [n, 'brand', false, null] as [string, string, boolean, null]),
      ...ABUSE_BRANDS.map((n) => [n, 'abuse', false, 'famous brand'] as [string, string, boolean, string]),
      ...OFFENSIVE_WORDS.map((w) => [w.word, 'abuse', w.anywhere, 'offensive'] as [string, string, boolean, string]),
    ];
    for (const [n, g, anywhere, note] of rows) {
      await queryRunner.query(
        `INSERT INTO public.reserved_names (name, name_group, match_anywhere, note) VALUES ($1, $2, $3, $4)
         ON CONFLICT (name) DO NOTHING`,
        [n, g, anywhere, note],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.reserved_names`);
  }
}
