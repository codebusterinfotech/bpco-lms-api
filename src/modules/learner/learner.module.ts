// src/modules/learner/learner.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CoursesModule } from '../courses/courses.module';
import { EnrolmentsModule } from '../enrolments/enrolments.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { QuizAttemptController } from './quiz-attempt.controller';
import { QuizAttemptService } from './quiz-attempt.service';
import { LearnerRuntimeController } from './learner-runtime.controller';
import { LearnerRuntimeService } from './learner-runtime.service';
import { TeamService } from './team.service';

/**
 * Learner runtime (M4). Home + my-courses, course detail + lesson delivery
 * (drip), lesson progress (complete/position), completion summary, and quiz
 * attempts (start / resume / answer / flag / submit / history). Certificates
 * are stubbed (501) until M6.
 */
@Module({
  imports: [AuthModule, CoursesModule, EnrolmentsModule, NotificationsModule, CertificatesModule],
  controllers: [QuizAttemptController, LearnerRuntimeController],
  providers: [QuizAttemptService, LearnerRuntimeService, TeamService],
})
export class LearnerModule {}
