// src/modules/enrolments/admin-enrolments.controller.ts
import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { AdminEnrolmentsService } from './admin-enrolments.service';
import { BulkDueDateDto, UpdateDueDateDto } from './dto/due-date.dto';
import { AssignEnrolmentDto, CancelEnrolmentDto, ReEnrolDto } from './dto/enrolment-actions.dto';

/** Admin enrolments management (M4 §1) + intent audit (§2). */
@ApiTags('admin-enrolments')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminEnrolmentsController {
  constructor(private readonly svc: AdminEnrolmentsService) {}

  @Post('enrolments')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Assign a course to users / departments / cohorts' })
  assign(@Body() body: AssignEnrolmentDto, @CurrentUser() u: AccessTokenPayload, @Headers('idempotency-key') key?: string) {
    return this.svc.assign(body, u, key);
  }

  @Post('enrolments/dry-run')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Preview an assignment without committing' })
  dryRun(@Body() body: AssignEnrolmentDto) {
    return this.svc.dryRun(body);
  }

  @Get('courses/:courseId/enrolments')
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: 'List enrolments for a course' })
  list(@Param('courseId') courseId: string, @Query() q: Record<string, unknown>, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.listForCourse(courseId, q, u);
  }

  @Get('courses/:courseId/enrolment-intents')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Audit list of assignment intents for a course' })
  intents(@Param('courseId') courseId: string, @Query() q: Record<string, unknown>, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.listIntents(courseId, q, u);
  }

  @Patch('enrolments/bulk-due-date')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Bulk-update due dates' })
  bulkDueDate(@Body() body: BulkDueDateDto) {
    return this.svc.bulkDueDate(body);
  }

  @Get('enrolments/:enrolmentId')
  @Roles('tenant_admin', 'instructor', 'learner')
  @ApiOperation({ summary: 'Single enrolment detail with progress breakdown' })
  detail(@Param('enrolmentId') enrolmentId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.detail(enrolmentId, u);
  }

  @Patch('enrolments/:enrolmentId/due-date')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Update a single enrolment due date' })
  dueDate(@Param('enrolmentId') enrolmentId: string, @Body() body: UpdateDueDateDto) {
    return this.svc.updateDueDate(enrolmentId, body);
  }

  @Post('enrolments/:enrolmentId/cancel')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Cancel an active enrolment' })
  cancel(@Param('enrolmentId') enrolmentId: string, @Body() body: CancelEnrolmentDto, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.cancel(enrolmentId, { reason: body.reason ?? undefined }, u);
  }

  @Post('enrolments/:enrolmentId/remind')
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: 'Send the learner an in-app course reminder (once per 24 hours) (LF17)' })
  remind(@Param('enrolmentId') enrolmentId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.remind(enrolmentId, u);
  }

  @Post('enrolments/:enrolmentId/quizzes/:quizId/extra-attempt')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Give the learner one more attempt at a quiz whose attempts are all used (OP160)' })
  extraAttempt(@Param('enrolmentId') enrolmentId: string, @Param('quizId') quizId: string, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.giveExtraAttempt(enrolmentId, quizId, u);
  }

  @Post('enrolments/:enrolmentId/re-enrol')
  @Roles('tenant_admin')
  @ApiOperation({ summary: 'Re-enrol a user in the same course' })
  reEnrol(@Param('enrolmentId') enrolmentId: string, @Body() body: ReEnrolDto, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.reEnrol(enrolmentId, body, u);
  }
}
