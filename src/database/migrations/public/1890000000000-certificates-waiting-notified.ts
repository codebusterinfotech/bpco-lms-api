// src/database/migrations/public/1890000000000-certificates-waiting-notified.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LF6 (DEC-69): the "certificates are waiting" email went to the workspace admins.
 * Cleared when nothing waits any more, so a later problem warns again.
 */
export class CertificatesWaitingNotified1890000000000 implements MigrationInterface {
  name = 'CertificatesWaitingNotified1890000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS certificates_waiting_notified_at TIMESTAMPTZ`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.tenants DROP COLUMN IF EXISTS certificates_waiting_notified_at`);
  }
}
