// src/database/migrations/public/1700000000-initial-public-schema.ts
import { MigrationInterface, QueryRunner } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Creates the public schema (18 platform-wide tables + extensions) by running
 * the canonical DDL extracted from docs/02-schema/schema.sql Part 1
 * (kept in sql/public-schema.sql so there's a single source of truth).
 */
export class InitialPublicSchema1700000000000 implements MigrationInterface {
  name = 'InitialPublicSchema1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const ddlPath = path.join(process.cwd(), 'sql', 'public-schema.sql');
    const ddl = fs.readFileSync(ddlPath, 'utf-8');
    await queryRunner.query(ddl);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop in dependency-safe order via CASCADE.
    const tables = [
      'sandbox_signups',
      'demo_signups',
      'certificate_registry',
      'notification_templates',
      'notification_event_types',
      'platform_audit_logs',
      'system_config',
      'platform_settings',
      'invoice_payments',
      'invoices',
      'billing_overrides',
      'tenant_subscriptions',
      'plans',
      'super_admin_sessions',
      'super_admins',
      'user_directory',
      'subdomain_reservations',
      'tenants',
    ];
    for (const t of tables) {
      await queryRunner.query(`DROP TABLE IF EXISTS public."${t}" CASCADE`);
    }
  }
}
