// src/entities/all-entities.ts
//
// OP98: every TypeORM entity, imported by name. The data source used to find entities by a
// file pattern; on Windows, started from a lowercase drive letter (cwd e: instead of E:), that
// search returned the files with "E:" while normal imports kept "e:", so Node loaded two copies of each
// entity class and sign-in failed ("No metadata for Identity"). A list of imports gives
// every part of the app the same classes. all-entities.spec.ts fails when a *.entity.ts file
// is missing here.
import { IdentityLogin } from './public/identity-login.entity';
import { IdentityPasswordResetToken } from './public/identity-password-reset-token.entity';
import { IdentityTrustedDevice } from './public/identity-trusted-device.entity';
import { Identity } from './public/identity.entity';
import { Tenant } from './public/tenant.entity';
import { UserDirectory } from './public/user-directory.entity';
import { CohortMember } from './tenant/cohort-member.entity';
import { Cohort } from './tenant/cohort.entity';
import { CourseCategory } from './tenant/course-category.entity';
import { CourseCollaborator } from './tenant/course-collaborator.entity';
import { CourseModule } from './tenant/course-module.entity';
import { Course } from './tenant/course.entity';
import { Department } from './tenant/department.entity';
import { Designation } from './tenant/designation.entity';
import { DueDateReminder } from './tenant/due-date-reminder.entity';
import { EnrolmentIntent } from './tenant/enrolment-intent.entity';
import { Enrolment } from './tenant/enrolment.entity';
import { InviteToken } from './tenant/invite-token.entity';
import { LessonAudio } from './tenant/lesson-audio.entity';
import { LessonExternalLink } from './tenant/lesson-external-link.entity';
import { LessonGalleryImage } from './tenant/lesson-gallery-image.entity';
import { LessonImageGallery } from './tenant/lesson-image-gallery.entity';
import { LessonPdf } from './tenant/lesson-pdf.entity';
import { LessonProgress } from './tenant/lesson-progress.entity';
import { LessonTextImage } from './tenant/lesson-text-image.entity';
import { LessonText } from './tenant/lesson-text.entity';
import { LessonVideo } from './tenant/lesson-video.entity';
import { LessonYoutube } from './tenant/lesson-youtube.entity';
import { Lesson } from './tenant/lesson.entity';
import { ModuleProgress } from './tenant/module-progress.entity';
import { Notification } from './tenant/notification.entity';
import { PasswordResetToken } from './tenant/password-reset-token.entity';
import { Place } from './tenant/place.entity';
import { QuizAttemptAnswer } from './tenant/quiz-attempt-answer.entity';
import { QuizAttemptFlag } from './tenant/quiz-attempt-flag.entity';
import { QuizAttemptGrant } from './tenant/quiz-attempt-grant.entity';
import { QuizAttempt } from './tenant/quiz-attempt.entity';
import { QuizQuestionOption } from './tenant/quiz-question-option.entity';
import { QuizQuestion } from './tenant/quiz-question.entity';
import { Quiz } from './tenant/quiz.entity';
import { Session } from './tenant/session.entity';
import { SignInEvent } from './tenant/sign-in-event.entity';
import { UserRole } from './tenant/user-role.entity';
import { User } from './tenant/user.entity';

export const ALL_ENTITIES = [
  IdentityLogin,
  IdentityPasswordResetToken,
  IdentityTrustedDevice,
  Identity,
  Tenant,
  UserDirectory,
  CohortMember,
  Cohort,
  CourseCategory,
  CourseCollaborator,
  CourseModule,
  Course,
  Department,
  Designation,
  DueDateReminder,
  EnrolmentIntent,
  Enrolment,
  InviteToken,
  LessonAudio,
  LessonExternalLink,
  LessonGalleryImage,
  LessonImageGallery,
  LessonPdf,
  LessonProgress,
  LessonTextImage,
  LessonText,
  LessonVideo,
  LessonYoutube,
  Lesson,
  ModuleProgress,
  Notification,
  PasswordResetToken,
  Place,
  QuizAttemptAnswer,
  QuizAttemptFlag,
  QuizAttemptGrant,
  QuizAttempt,
  QuizQuestionOption,
  QuizQuestion,
  Quiz,
  Session,
  SignInEvent,
  UserRole,
  User,
];
