"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALL_ENTITIES = void 0;
const identity_login_entity_1 = require("./public/identity-login.entity");
const identity_password_reset_token_entity_1 = require("./public/identity-password-reset-token.entity");
const identity_trusted_device_entity_1 = require("./public/identity-trusted-device.entity");
const identity_entity_1 = require("./public/identity.entity");
const tenant_entity_1 = require("./public/tenant.entity");
const user_directory_entity_1 = require("./public/user-directory.entity");
const cohort_member_entity_1 = require("./tenant/cohort-member.entity");
const cohort_entity_1 = require("./tenant/cohort.entity");
const course_category_entity_1 = require("./tenant/course-category.entity");
const course_collaborator_entity_1 = require("./tenant/course-collaborator.entity");
const course_module_entity_1 = require("./tenant/course-module.entity");
const course_entity_1 = require("./tenant/course.entity");
const department_entity_1 = require("./tenant/department.entity");
const designation_entity_1 = require("./tenant/designation.entity");
const due_date_reminder_entity_1 = require("./tenant/due-date-reminder.entity");
const enrolment_intent_entity_1 = require("./tenant/enrolment-intent.entity");
const enrolment_entity_1 = require("./tenant/enrolment.entity");
const invite_token_entity_1 = require("./tenant/invite-token.entity");
const lesson_audio_entity_1 = require("./tenant/lesson-audio.entity");
const lesson_external_link_entity_1 = require("./tenant/lesson-external-link.entity");
const lesson_gallery_image_entity_1 = require("./tenant/lesson-gallery-image.entity");
const lesson_image_gallery_entity_1 = require("./tenant/lesson-image-gallery.entity");
const lesson_pdf_entity_1 = require("./tenant/lesson-pdf.entity");
const lesson_progress_entity_1 = require("./tenant/lesson-progress.entity");
const lesson_text_image_entity_1 = require("./tenant/lesson-text-image.entity");
const lesson_text_entity_1 = require("./tenant/lesson-text.entity");
const lesson_video_entity_1 = require("./tenant/lesson-video.entity");
const lesson_youtube_entity_1 = require("./tenant/lesson-youtube.entity");
const lesson_entity_1 = require("./tenant/lesson.entity");
const module_progress_entity_1 = require("./tenant/module-progress.entity");
const notification_entity_1 = require("./tenant/notification.entity");
const password_reset_token_entity_1 = require("./tenant/password-reset-token.entity");
const place_entity_1 = require("./tenant/place.entity");
const quiz_attempt_answer_entity_1 = require("./tenant/quiz-attempt-answer.entity");
const quiz_attempt_flag_entity_1 = require("./tenant/quiz-attempt-flag.entity");
const quiz_attempt_grant_entity_1 = require("./tenant/quiz-attempt-grant.entity");
const quiz_attempt_entity_1 = require("./tenant/quiz-attempt.entity");
const quiz_question_option_entity_1 = require("./tenant/quiz-question-option.entity");
const quiz_question_entity_1 = require("./tenant/quiz-question.entity");
const quiz_entity_1 = require("./tenant/quiz.entity");
const session_entity_1 = require("./tenant/session.entity");
const sign_in_event_entity_1 = require("./tenant/sign-in-event.entity");
const user_role_entity_1 = require("./tenant/user-role.entity");
const user_entity_1 = require("./tenant/user.entity");
exports.ALL_ENTITIES = [
    identity_login_entity_1.IdentityLogin,
    identity_password_reset_token_entity_1.IdentityPasswordResetToken,
    identity_trusted_device_entity_1.IdentityTrustedDevice,
    identity_entity_1.Identity,
    tenant_entity_1.Tenant,
    user_directory_entity_1.UserDirectory,
    cohort_member_entity_1.CohortMember,
    cohort_entity_1.Cohort,
    course_category_entity_1.CourseCategory,
    course_collaborator_entity_1.CourseCollaborator,
    course_module_entity_1.CourseModule,
    course_entity_1.Course,
    department_entity_1.Department,
    designation_entity_1.Designation,
    due_date_reminder_entity_1.DueDateReminder,
    enrolment_intent_entity_1.EnrolmentIntent,
    enrolment_entity_1.Enrolment,
    invite_token_entity_1.InviteToken,
    lesson_audio_entity_1.LessonAudio,
    lesson_external_link_entity_1.LessonExternalLink,
    lesson_gallery_image_entity_1.LessonGalleryImage,
    lesson_image_gallery_entity_1.LessonImageGallery,
    lesson_pdf_entity_1.LessonPdf,
    lesson_progress_entity_1.LessonProgress,
    lesson_text_image_entity_1.LessonTextImage,
    lesson_text_entity_1.LessonText,
    lesson_video_entity_1.LessonVideo,
    lesson_youtube_entity_1.LessonYoutube,
    lesson_entity_1.Lesson,
    module_progress_entity_1.ModuleProgress,
    notification_entity_1.Notification,
    password_reset_token_entity_1.PasswordResetToken,
    place_entity_1.Place,
    quiz_attempt_answer_entity_1.QuizAttemptAnswer,
    quiz_attempt_flag_entity_1.QuizAttemptFlag,
    quiz_attempt_grant_entity_1.QuizAttemptGrant,
    quiz_attempt_entity_1.QuizAttempt,
    quiz_question_option_entity_1.QuizQuestionOption,
    quiz_question_entity_1.QuizQuestion,
    quiz_entity_1.Quiz,
    session_entity_1.Session,
    sign_in_event_entity_1.SignInEvent,
    user_role_entity_1.UserRole,
    user_entity_1.User,
];
//# sourceMappingURL=all-entities.js.map