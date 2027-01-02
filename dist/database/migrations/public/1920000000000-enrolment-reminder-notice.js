"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EnrolmentReminderNotice1920000000000 = void 0;
class EnrolmentReminderNotice1920000000000 {
    name = 'EnrolmentReminderNotice1920000000000';
    async up(queryRunner) {
        await queryRunner.query(`INSERT INTO public.notification_event_types
         (event_key, display_name, category, default_recipient, default_channels, is_mandatory, is_email_mandatory, sort_order)
       SELECT 'enrolment_reminder', 'Course reminder', 'course', 'learner', '["in_app"]'::jsonb, false, false, 12
       WHERE NOT EXISTS (SELECT 1 FROM public.notification_event_types WHERE event_key = 'enrolment_reminder')`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DELETE FROM public.notification_event_types WHERE event_key = 'enrolment_reminder'`);
    }
}
exports.EnrolmentReminderNotice1920000000000 = EnrolmentReminderNotice1920000000000;
//# sourceMappingURL=1920000000000-enrolment-reminder-notice.js.map