// src/modules/admin-dashboard/admin-dashboard.controller.ts
import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { AdminDashboardService } from './admin-dashboard.service';
import type { DashboardSummary } from './dashboard.types';

/**
 * M6.5 — tenant admin dashboard. Read-only aggregation over M2-M6 (api-spec §1/§2).
 * Admin-only + tenant-scoped, same guard stack as M5 Reports Hub.
 */
@ApiTags('admin-dashboard')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class AdminDashboardController {
  constructor(private readonly svc: AdminDashboardService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Aggregated admin dashboard payload (KPIs, trend, feed, top courses, alerts)' })
  getSummary(@CurrentUser() u: AccessTokenPayload): Promise<DashboardSummary> {
    return this.svc.getSummary(u.subdomain);
  }

  @Post('refresh')
  @HttpCode(204)
  @ApiOperation({ summary: 'Bust the dashboard cache (rate-limited per admin user)' })
  async refresh(@CurrentUser() u: AccessTokenPayload): Promise<void> {
    await this.svc.refresh(u.subdomain, u.sub);
  }

  /** LF49: hide the "Get started" card for the whole workspace. */
  @Post('setup/hide')
  @HttpCode(204)
  @ApiOperation({ summary: 'Hide the Get started checklist on the dashboard (whole workspace)' })
  async hideSetup(@CurrentUser() u: AccessTokenPayload): Promise<void> {
    await this.svc.hideSetup(u.subdomain);
  }
}
