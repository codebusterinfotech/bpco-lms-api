// src/database/migrations/public/1820000000000-identity-last-workspace.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-2.3 (DEC-20, Q1 a): the workspace a person last entered. The central
 * sign-in on app. takes them straight there when they have several.
 */
export class IdentityLastWorkspace1820000000000 implements MigrationInterface {
  name = 'IdentityLastWorkspace1820000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE public.identities ADD COLUMN IF NOT EXISTS last_tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.identities DROP COLUMN IF EXISTS last_tenant_id`);
  }
}
