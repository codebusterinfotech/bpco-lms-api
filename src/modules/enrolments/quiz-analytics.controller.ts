// src/modules/enrolments/quiz-analytics.controller.ts
import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { QuizAnalyticsService } from './quiz-analytics.service';

/** Admin/instructor quiz analytics + attempt inspection (M4 §3). */
@ApiTags('admin-quiz-analytics')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class QuizAnalyticsController {
  constructor(private readonly svc: QuizAnalyticsService) {}

  @Get('courses/:courseId/quiz-analytics')
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: 'Aggregate quiz analytics across a course' })
  courseAnalytics(@Param('courseId') courseId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.courseAnalytics(courseId, u);
  }

  @Get('courses/:courseId/progress-analytics')
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: 'Enrolment trend for a range (7, 30, 90, all) and the completion mix of a course (LF16)' })
  progressAnalytics(
    @Param('courseId') courseId: string,
    @Query('range') range: string,
    @CurrentUser() u: AccessTokenPayload,
  ) {
    return this.svc.progressAnalytics(courseId, String(range ?? '30'), u);
  }

  @Get('quizzes/:quizId/attempts')
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: 'All submitted attempts for a quiz' })
  quizAttempts(@Param('quizId') quizId: string, @Query() q: Record<string, unknown>, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.quizAttempts(quizId, q, u);
  }

  // Never for learners: this shows every correct answer. Their own route is GET /learner/attempts/:id (SEC39).
  @Get('attempts/:attemptId')
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: 'Single attempt detail with per-question responses' })
  attemptDetail(@Param('attemptId') attemptId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.attemptDetail(attemptId, u);
  }
}
