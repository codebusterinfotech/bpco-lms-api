// src/modules/settings/tenant-settings.controller.ts
import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { TenantSettingsService } from './tenant-settings.service';

/** Tenant master settings. Tenant Admin only. */
@ApiTags('tenant-settings')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/tenant-settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class TenantSettingsController {
  constructor(private readonly svc: TenantSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Fetch tenant master settings' })
  get() {
    return this.svc.get();
  }

  @Patch()
  @ApiOperation({ summary: 'Update tenant master settings' })
  patch(@Body() body: Record<string, unknown>, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.patch(body, u.sub);
  }
}
