// src/modules/reports/my-team.controller.ts
import { Controller, Get, Post, Body, Headers, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { MyTeamService } from './my-team.service';
import { ManagerEnrolDto } from './dto/manager-enrol.dto';

/** M5 §6/§7 — manager dashboard, team roster, direct reports, enrol course picker. */
@ApiTags('my-team')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'manager')
export class MyTeamController {
  constructor(private readonly svc: MyTeamService) {}

  @Get('my-team/dashboard')
  @ApiOperation({ summary: 'Manager dashboard aggregates' })
  dashboard(@CurrentUser() u: AccessTokenPayload) {
    return this.svc.dashboard(u);
  }

  @Get('my-team/direct-reports')
  @ApiOperation({ summary: 'Direct-reports picker for the enrol wizard' })
  directReports(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.directReports(u, q);
  }

  @Get('my-team')
  @ApiOperation({ summary: 'Manager team roster' })
  roster(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.roster(u, q);
  }

  @Get('enrol/courses')
  @ApiOperation({ summary: 'Published-course picker for manager enrolment' })
  enrolCourses(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.enrolCourses(u, q);
  }

  @Post('enrol/team/dry-run')
  @ApiOperation({ summary: 'Preview a manager enrolment (wizard review)' })
  enrolTeamDryRun(@CurrentUser() u: AccessTokenPayload, @Body() body: ManagerEnrolDto) {
    return this.svc.enrolTeamDryRun(u, body as unknown as Record<string, unknown>);
  }

  @Post('enrol/team')
  @ApiOperation({ summary: 'Commit a manager enrolment (source_type=manager)' })
  enrolTeam(
    @CurrentUser() u: AccessTokenPayload,
    @Body() body: ManagerEnrolDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.svc.enrolTeam(u, body as unknown as Record<string, unknown>, idempotencyKey);
  }
}
