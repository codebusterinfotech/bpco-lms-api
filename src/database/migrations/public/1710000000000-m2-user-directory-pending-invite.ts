// src/database/migrations/public/1710000000000-m2-user-directory-pending-invite.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Module 2: allow `pending_invite` in public.user_directory.status so invited
 * (not-yet-active) users can be mirrored to the directory at invite time.
 * Additive — only widens the CHECK constraint.
 */
export class M2UserDirectoryPendingInvite1710000000000
  implements MigrationInterface
{
  name = 'M2UserDirectoryPendingInvite1710000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE public.user_directory DROP CONSTRAINT IF EXISTS user_directory_status_check`,
    );
    await queryRunner.query(
      `ALTER TABLE public.user_directory ADD CONSTRAINT user_directory_status_check
         CHECK (status IN ('active','locked','deactivated','pending_invite'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert to the original set. Any existing 'pending_invite' rows must be
    // resolved first, or this ALTER will fail (expected on a true revert).
    await queryRunner.query(
      `ALTER TABLE public.user_directory DROP CONSTRAINT IF EXISTS user_directory_status_check`,
    );
    await queryRunner.query(
      `ALTER TABLE public.user_directory ADD CONSTRAINT user_directory_status_check
         CHECK (status IN ('active','locked','deactivated'))`,
    );
  }
}
