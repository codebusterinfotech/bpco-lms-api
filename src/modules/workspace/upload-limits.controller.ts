// src/modules/workspace/upload-limits.controller.ts
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UploadLimitsDto, UploadLimitsService } from './upload-limits.service';

/** LF83: the admin app shows and pre-checks the same limits the API enforces. */
@ApiTags('workspace')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/upload-limits')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'instructor')
export class UploadLimitsController {
  constructor(private readonly limits: UploadLimitsService) {}

  @Get()
  @ApiOperation({ summary: 'Upload size limits (from the platform settings)' })
  get(): Promise<UploadLimitsDto> {
    return this.limits.all();
  }
}
