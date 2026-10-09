// src/database/migrations/public/1780000000000-directory-identity-required.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-1.12 (BP-1.2 step C): every membership row in public.user_directory is
 * linked to a login. Stops with an error if any row is not (nothing is guessed).
 */
export class DirectoryIdentityRequired1780000000000 implements MigrationInterface {
  name = 'DirectoryIdentityRequired1780000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM public.user_directory WHERE identity_id IS NULL`);
    if (n > 0) {
      throw new Error(`BP-1.12: ${n} user_directory row(s) have no identity_id; link them before this migration`);
    }
    await queryRunner.query(`ALTER TABLE public.user_directory ALTER COLUMN identity_id SET NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.user_directory ALTER COLUMN identity_id DROP NOT NULL`);
  }
}
