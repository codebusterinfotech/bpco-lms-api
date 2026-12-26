// src/modules/org/controllers/designations.controller.ts
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { DesignationsService } from '../services/designations.service';

/**
 * SW24: the company's list of designations, for the admin app (the course settings tick them).
 * Read only: the list comes from the company (SW20).
 */
@ApiTags('designations')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('designations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'instructor', 'manager')
export class DesignationsController {
  constructor(private readonly svc: DesignationsService) {}

  @Get()
  @ApiOperation({ summary: 'List the designations, in the order of hierarchy' })
  list() {
    return this.svc.list();
  }
}
