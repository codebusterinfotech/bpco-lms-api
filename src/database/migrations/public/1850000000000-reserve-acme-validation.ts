// src/database/migrations/public/1850000000000-reserve-acme-validation.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * acme-validation.elevityhub.com is the DNS zone delegated to deSEC for the
 * wildcard SSL renewal (08-decisions PARKED-1), so no workspace may take that
 * name. Same pattern as SyncSystemNames1790000000000; idempotent.
 */
export class ReserveAcmeValidation1850000000000 implements MigrationInterface {
  name = 'ReserveAcmeValidation1850000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO public.reserved_names (name, name_group, match_anywhere, note)
       VALUES ('acme-validation', 'system', false, 'DNS zone for SSL renewal (deSEC)')
       ON CONFLICT (name) DO NOTHING`,
    );
  }

  public async down(): Promise<void> {
    // Nothing to undo safely (same as SyncSystemNames: the name may block a request already).
  }
}
