// src/modules/preview/preview.controller.ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CourseAccessGuard } from '../../common/guards/course-access.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CourseAccess } from '../../common/decorators/course-access.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { PreviewGuard } from './preview.guard';
import { PreviewTokenService, PreviewClaims } from './preview-token.service';
import { PreviewService } from './preview.service';

interface PreviewReq extends Request {
  preview: PreviewClaims;
}

/** §1 — mint a preview token (admin session; tenant-admin or course collaborator). */
@ApiExcludeController()
@Controller('courses/:courseId')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class PreviewTokenController {
  constructor(
    private readonly tokens: PreviewTokenService,
    private readonly preview: PreviewService,
  ) {}

  @Post('preview-tokens')
  @CourseAccess({ source: 'course', param: 'courseId' })
  @HttpCode(201)
  async createToken(
    @Param('courseId') courseId: string,
    @Body() dto: { lessonId?: string; ttlSeconds?: number },
    @CurrentUser() user: AccessTokenPayload,
    @Req() req: Request,
  ) {
    await this.preview.assertPreviewableCourse(courseId);
    const { token, expiresAt } = await this.tokens.sign(
      courseId,
      user.sub,
      user.tenant_id,
      dto?.ttlSeconds,
    );
    const host = req.headers['x-forwarded-host'] ?? req.headers.host ?? '';
    const proto = (req.headers['x-forwarded-proto'] as string) ?? 'https';
    const lessonPart = dto?.lessonId ? `/lessons/${dto.lessonId}` : '';
    const previewUrl = host
      ? `${proto}://${host}/preview/courses/${courseId}${lessonPart}?token=${token}`
      : null;
    return { token, previewUrl, expiresAt };
  }
}

/** §2/§3/§5 — preview runtime endpoints (Bearer preview token). */
@ApiExcludeController()
@Controller('courses/:courseId/preview')
@UseGuards(PreviewGuard)
export class PreviewRuntimeController {
  constructor(private readonly preview: PreviewService) {}

  @Get('lessons/:lessonId')
  getLesson(
    @Param('courseId') courseId: string,
    @Param('lessonId') lessonId: string,
    @Req() req: PreviewReq,
  ) {
    return this.preview.getLesson(courseId, lessonId, req.preview.sub);
  }

  @Post('lessons/:lessonId/quiz-attempts')
  @HttpCode(200)
  gradeQuiz(
    @Param('courseId') courseId: string,
    @Param('lessonId') lessonId: string,
    @Body() body: { answers?: { questionId: string; optionIds?: string[]; text?: string }[]; startedAt?: string; submittedAt?: string },
    @Req() req: PreviewReq,
  ) {
    return this.preview.gradeQuizAttempt(courseId, lessonId, body, req.preview.sub);
  }

  @Post('lessons/:lessonId/refresh-media-urls')
  @HttpCode(200)
  refreshMedia(
    @Param('courseId') courseId: string,
    @Param('lessonId') lessonId: string,
    @Req() req: PreviewReq,
  ) {
    return this.preview.refreshMedia(courseId, lessonId, req.preview.sub);
  }
}
