// src/database/migrations/public/1880000000000-identity-email-unproven.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/** SEC38: marks logins whose password or email was set by an admin with no proof of the email. */
export class IdentityEmailUnproven1880000000000 implements MigrationInterface {
  name = 'IdentityEmailUnproven1880000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.identities ADD COLUMN IF NOT EXISTS email_unproven BOOLEAN NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.identities DROP COLUMN IF EXISTS email_unproven`);
  }
}
