// src/modules/courses/controllers/quiz.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CourseAccessGuard } from '../../../common/guards/course-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CourseAccess } from '../../../common/decorators/course-access.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { QuizService } from '../services/quiz.service';
import { ReorderQuestionsDto, UpdateQuizDto, UpsertQuestionDto } from '../dto/quiz.dto';

@ApiTags('quiz')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class QuizController {
  constructor(private readonly svc: QuizService) {}

  @Get('lessons/:id/quiz')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get (or create) the quiz for a quiz lesson, with questions' })
  getForLesson(@Param('id') id: string, @CurrentUser() user: AccessTokenPayload) {
    return this.svc.getOrCreateForLesson(id, user.sub);
  }

  @Patch('quizzes/:quizId')
  @CourseAccess({ source: 'quiz', param: 'quizId' })
  @ApiOperation({ summary: 'Update quiz configuration' })
  updateConfig(@Param('quizId') quizId: string, @Body() dto: UpdateQuizDto) {
    return this.svc.updateConfig(quizId, dto);
  }

  @Post('quizzes/:quizId/apply-to-course')
  @CourseAccess({ source: 'quiz', param: 'quizId' })
  @ApiOperation({ summary: "Copy this quiz's settings to every other quiz in its course (OP160)" })
  applyToCourse(@Param('quizId') quizId: string) {
    return this.svc.applyToCourse(quizId);
  }

  @Post('quizzes/:quizId/questions')
  @CourseAccess({ source: 'quiz', param: 'quizId' })
  @ApiOperation({ summary: 'Add a question (with options) to a quiz' })
  addQuestion(
    @Param('quizId') quizId: string,
    @Body() dto: UpsertQuestionDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.svc.addQuestion(quizId, dto, user.sub);
  }

  @Patch('quizzes/:quizId/questions/reorder')
  @CourseAccess({ source: 'quiz', param: 'quizId' })
  @ApiOperation({ summary: 'Reorder quiz questions' })
  reorderQuestions(@Param('quizId') quizId: string, @Body() dto: ReorderQuestionsDto) {
    return this.svc.reorderQuestions(quizId, Array.isArray(dto.order) ? dto.order : []);
  }

  @Patch('quizzes/:quizId/questions/:questionId')
  @CourseAccess({ source: 'quiz', param: 'quizId' })
  @ApiOperation({ summary: 'Update a question (with options)' })
  updateQuestion(
    @Param('quizId') quizId: string,
    @Param('questionId') questionId: string,
    @Body() dto: UpsertQuestionDto,
  ) {
    return this.svc.updateQuestion(quizId, questionId, dto);
  }

  @Delete('quizzes/:quizId/questions/:questionId')
  @CourseAccess({ source: 'quiz', param: 'quizId' })
  @ApiOperation({ summary: 'Delete a question' })
  deleteQuestion(@Param('quizId') quizId: string, @Param('questionId') questionId: string) {
    return this.svc.deleteQuestion(quizId, questionId);
  }
}
