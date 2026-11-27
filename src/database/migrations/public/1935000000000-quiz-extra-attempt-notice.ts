// src/database/migrations/public/1935000000000-quiz-extra-attempt-notice.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * OP160 (user 3a): "Give one more attempt" on an enrolment tells the learner in the app.
 * Adds the notice type to the catalog (learner bell, in-app only, not mandatory), so admins
 * can switch it off on the Notification settings page.
 */
export class QuizExtraAttemptNotice1935000000000 implements MigrationInterface {
  name = 'QuizExtraAttemptNotice1935000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO public.notification_event_types
         (event_key, display_name, category, default_recipient, default_channels, is_mandatory, is_email_mandatory, sort_order)
       SELECT 'quiz_extra_attempt', 'One more quiz attempt', 'quiz', 'learner', '["in_app"]'::jsonb, false, false, 23
       WHERE NOT EXISTS (SELECT 1 FROM public.notification_event_types WHERE event_key = 'quiz_extra_attempt')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM public.notification_event_types WHERE event_key = 'quiz_extra_attempt'`);
  }
}
