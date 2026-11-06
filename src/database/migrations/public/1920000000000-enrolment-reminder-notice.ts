// src/database/migrations/public/1920000000000-enrolment-reminder-notice.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LF17: "Send reminder" on an enrolment sends the learner an in-app "Course reminder" notice.
 * Adds the notice type to the catalog (learner bell, in-app only, not mandatory), so admins
 * can switch it off on the Notification settings page.
 */
export class EnrolmentReminderNotice1920000000000 implements MigrationInterface {
  name = 'EnrolmentReminderNotice1920000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO public.notification_event_types
         (event_key, display_name, category, default_recipient, default_channels, is_mandatory, is_email_mandatory, sort_order)
       SELECT 'enrolment_reminder', 'Course reminder', 'course', 'learner', '["in_app"]'::jsonb, false, false, 12
       WHERE NOT EXISTS (SELECT 1 FROM public.notification_event_types WHERE event_key = 'enrolment_reminder')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM public.notification_event_types WHERE event_key = 'enrolment_reminder'`);
  }
}
