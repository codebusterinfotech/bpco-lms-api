// src/modules/learner/quiz-attempt.controller.ts
import { Body, Controller, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { QuizAttemptService } from './quiz-attempt.service';

/** Learner quiz runtime (M4 §7). Auth: learner session. */
@ApiTags('learner')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('learner')
@UseGuards(JwtAuthGuard)
export class QuizAttemptController {
  constructor(private readonly svc: QuizAttemptService) {}

  @Post('quizzes/:quizId/attempts')
  @HttpCode(201)
  @ApiOperation({ summary: 'Start a quiz attempt' })
  start(@Param('quizId') quizId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.start(quizId, u.sub);
  }

  @Get('attempts/:attemptId')
  @ApiOperation({ summary: 'Get an attempt (resume state or graded result)' })
  get(@Param('attemptId') attemptId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.get(attemptId, u.sub);
  }

  @Patch('attempts/:attemptId/answers')
  @HttpCode(204)
  @ApiOperation({ summary: 'Save answers during an in-progress attempt' })
  async answers(
    @Param('attemptId') attemptId: string,
    @Body() body: { answers: { question_id: string; selected_option_ids: string[] }[] },
    @CurrentUser() u: AccessTokenPayload,
  ): Promise<void> {
    await this.svc.saveAnswers(attemptId, u.sub, body?.answers ?? []);
  }

  @Patch('attempts/:attemptId/flag')
  @ApiOperation({ summary: 'Toggle flagged-for-review on a question' })
  flag(
    @Param('attemptId') attemptId: string,
    @Body() body: { question_id: string; flagged: boolean },
    @CurrentUser() u: AccessTokenPayload,
  ) {
    return this.svc.flag(attemptId, u.sub, body.question_id, !!body.flagged);
  }

  @Post('attempts/:attemptId/submit')
  @HttpCode(200)
  @ApiOperation({ summary: 'Submit an attempt for scoring' })
  submit(@Param('attemptId') attemptId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.submit(attemptId, u.sub);
  }

  @Get('quizzes/:quizId/attempts')
  @ApiOperation({ summary: "The learner's attempt history for a quiz" })
  list(@Param('quizId') quizId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.list(quizId, u.sub);
  }
}
