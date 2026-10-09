// src/database/migrations/public/1740000000000-identity-devices.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BP-1.6 / DEC-25: browsers a person has signed in from, for the new-device
 * sign-in email. The browser holds a random id in the `elevity_dev` cookie;
 * only its SHA-256 is stored, per person.
 */
export class IdentityDevices1740000000000 implements MigrationInterface {
  name = 'IdentityDevices1740000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.identity_devices (
        id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        identity_id    UUID NOT NULL REFERENCES public.identities(id) ON DELETE CASCADE,
        token_hash     CHAR(64) NOT NULL,
        user_agent     TEXT,
        first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (identity_id, token_hash)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.identity_devices`);
  }
}
