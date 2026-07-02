// src/modules/learner/learner.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';

/**
 * Learner runtime (M8 slice). Starts with lesson progress events; enrolment
 * catalog / my-courses / quiz attempts / certificates are follow-up passes.
 */
@Module({
  imports: [AuthModule], // provides JwtAuthGuard + deps
  controllers: [ProgressController],
  providers: [ProgressService],
})
export class LearnerModule {}
