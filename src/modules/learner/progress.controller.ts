// src/modules/learner/progress.controller.ts
import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ProgressService } from './progress.service';
import { ProgressEventDto } from './dto/progress-event.dto';

/** Learner runtime — lesson progress (spec §4). Any authenticated user. */
@ApiTags('learner')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('me/lessons')
@UseGuards(JwtAuthGuard)
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Post(':lessonId/progress-events')
  @HttpCode(200)
  @ApiOperation({ summary: 'Record a learner progress event for a lesson' })
  record(
    @Param('lessonId') lessonId: string,
    @Body() dto: ProgressEventDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.progress.recordEvent(lessonId, user.sub, dto);
  }
}
