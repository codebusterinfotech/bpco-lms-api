// src/modules/audit/audit-logs.controller.ts
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuditLogsQueryDto } from './audit-logs.dto';
import { AuditLogsService } from './audit-logs.service';

@ApiTags('audit-logs')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class AuditLogsController {
  constructor(private readonly svc: AuditLogsService) {}

  @Get()
  @ApiOperation({ summary: 'This workspace’s audit log, newest first' })
  list(@Query() query: AuditLogsQueryDto) {
    return this.svc.list(query);
  }
}
