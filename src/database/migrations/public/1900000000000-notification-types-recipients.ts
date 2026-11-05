// src/database/migrations/public/1900000000000-notification-types-recipients.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LF7: 8 notice types the API sends were missing from the catalog, so their recipient (and so
 * which app's bell shows them) was unknown. Adds them; existing rows are left as they are.
 * default_recipient decides the app: learner types go to the learner bell, admin types
 * (tenant_admin, all_tenant_admins, manager) to the admin bell.
 */
const ROWS: [string, string, string, string, number][] = [
  // event_key, display_name, category, default_recipient, sort_order
  ['enrolment_created', 'Course assigned (sent)', 'course', 'learner', 11],
  ['re_enrolled', 'Re-enrolled in a course', 'course', 'learner', 18],
  ['completion_expired', 'Training expired', 'course', 'learner', 19],
  ['certificate_reissued', 'Certificate re-issued', 'certificate', 'learner', 31],
  ['learner_completion_expired', 'A learner\'s training expired', 'course', 'all_tenant_admins', 65],
  ['auto_reenrol_skipped', 'Auto re-enrol skipped', 'course', 'all_tenant_admins', 66],
  ['report_export_ready', 'Report export ready', 'system', 'tenant_admin', 67],
  ['report_export_failed', 'Report export failed', 'system', 'tenant_admin', 68],
];

export class NotificationTypesRecipients1900000000000 implements MigrationInterface {
  name = 'NotificationTypesRecipients1900000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [key, name, category, recipient, sort] of ROWS) {
      await queryRunner.query(
        `INSERT INTO public.notification_event_types
           (event_key, display_name, category, default_recipient, default_channels, is_mandatory, is_email_mandatory, sort_order)
         SELECT $1::varchar, $2::varchar, $3::varchar, $4::varchar, '["in_app"]'::jsonb, false, false, $5::int
          WHERE NOT EXISTS (SELECT 1 FROM public.notification_event_types WHERE event_key = $1::varchar)`,
        [key, name, category, recipient, sort],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM public.notification_event_types WHERE event_key = ANY($1)`, [ROWS.map((r) => r[0])]);
  }
}
