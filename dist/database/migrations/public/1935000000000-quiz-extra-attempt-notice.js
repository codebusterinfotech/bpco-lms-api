"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizExtraAttemptNotice1935000000000 = void 0;
class QuizExtraAttemptNotice1935000000000 {
    name = 'QuizExtraAttemptNotice1935000000000';
    async up(queryRunner) {
        await queryRunner.query(`INSERT INTO public.notification_event_types
         (event_key, display_name, category, default_recipient, default_channels, is_mandatory, is_email_mandatory, sort_order)
       SELECT 'quiz_extra_attempt', 'One more quiz attempt', 'quiz', 'learner', '["in_app"]'::jsonb, false, false, 23
       WHERE NOT EXISTS (SELECT 1 FROM public.notification_event_types WHERE event_key = 'quiz_extra_attempt')`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DELETE FROM public.notification_event_types WHERE event_key = 'quiz_extra_attempt'`);
    }
}
exports.QuizExtraAttemptNotice1935000000000 = QuizExtraAttemptNotice1935000000000;
//# sourceMappingURL=1935000000000-quiz-extra-attempt-notice.js.map