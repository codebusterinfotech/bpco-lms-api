// src/modules/reports/user-detail.controller.ts
import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { UserDetailService } from './user-detail.service';

/** M5 §3 — cross-course user detail tabs. Admin (any user) or manager (direct reports). */
@ApiTags('user-detail')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'manager')
export class UserDetailController {
  constructor(private readonly svc: UserDetailService) {}

  @Get(':userId')
  @ApiOperation({ summary: 'User header profile (scope-enforced; 404 off-scope)' })
  profile(@Param('userId') userId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.profile(userId, u);
  }

  @Get(':userId/enrolments')
  @ApiOperation({ summary: "A user's cross-course enrolments" })
  enrolments(@Param('userId') userId: string, @CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.enrolments(userId, u, q);
  }

  @Get(':userId/quiz-history')
  @ApiOperation({ summary: "A user's cross-course quiz attempts" })
  quizHistory(@Param('userId') userId: string, @CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.quizHistory(userId, u, q);
  }

  @Get(':userId/activity')
  @ApiOperation({ summary: "A user's session + lesson activity" })
  activity(@Param('userId') userId: string, @CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.activity(userId, u, q);
  }
}
