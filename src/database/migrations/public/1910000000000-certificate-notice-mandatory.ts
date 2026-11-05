// src/database/migrations/public/1910000000000-certificate-notice-mandatory.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Found in the DEV session 2026-11-05: on DEV the "Certificate issued" notice was not mandatory
 * in the catalog (sql/seeds.sql says it is), so a workspace admin could switch it off (LF15 page).
 * Sets it mandatory in every environment. It is still sent only when a certificate is issued,
 * i.e. only for courses with "Issue a certificate on course completion" on.
 */
export class CertificateNoticeMandatory1910000000000 implements MigrationInterface {
  name = 'CertificateNoticeMandatory1910000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE public.notification_event_types SET is_mandatory = true WHERE event_key = 'certificate_issued'`,
    );
  }

  public async down(): Promise<void> {
    // Not reverted: the seed has always meant it to be mandatory.
  }
}
