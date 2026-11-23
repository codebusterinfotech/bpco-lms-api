// src/modules/audit/audit-logs.controller.ts
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AccessTokenPayload } from '../auth/auth.constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuditLogsQueryDto, SignInEventsQueryDto } from './audit-logs.dto';
import { AuditLogsService } from './audit-logs.service';

/**
 * The workspace's audit log, two tabs (OP71, DEC-186). Admins: both, whole. Instructors:
 * "Changes" of their own courses. Managers: "Sign-in activity" of their team. Never the IP.
 */
@ApiTags('audit-logs')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AuditLogsController {
  constructor(private readonly svc: AuditLogsService) {}

  @Get()
  @Roles('tenant_admin', 'instructor')
  @ApiOperation({ summary: '"Changes": who changed what, newest first' })
  list(@Query() query: AuditLogsQueryDto, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.list(query, { sub: u.sub, roles: u.roles ?? [] });
  }

  @Get('sign-ins')
  @Roles('tenant_admin', 'manager')
  @ApiOperation({ summary: '"Sign-in activity": every sign-in and account security event, newest first' })
  signIns(@Query() query: SignInEventsQueryDto, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.listSignIns(query, { sub: u.sub, roles: u.roles ?? [] });
  }
}
