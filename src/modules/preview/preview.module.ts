// src/modules/preview/preview.module.ts
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from '../auth/auth.module';
import { CoursesModule } from '../courses/courses.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CourseAccessGuard } from '../../common/guards/course-access.guard';
import { PreviewTokenController, PreviewRuntimeController } from './preview.controller';
import { PreviewService } from './preview.service';
import { PreviewTokenService } from './preview-token.service';
import { PreviewGuard } from './preview.guard';

/**
 * Module 3 — Learner Preview API. Author-facing wrapper around the (future M8)
 * learner runtime: mint a course-scoped preview token, fetch lesson payloads,
 * grade quiz attempts (no persistence), refresh signed media URLs.
 */
@Module({
  imports: [AuthModule, CoursesModule, JwtModule.register({})],
  controllers: [PreviewTokenController, PreviewRuntimeController],
  providers: [PreviewService, PreviewTokenService, PreviewGuard, RolesGuard, CourseAccessGuard],
})
export class PreviewModule {}
