// src/modules/workspace/workspace-status.controller.ts
import { WorkspaceLimitsService } from './workspace-limits.service';
import { Controller, Get, NotFoundException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { AllowWithoutPasswordChange } from '../../common/decorators/allow-without-password-change.decorator';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-without-two-factor.decorator';
import { AllowWhenPaused, billingUrl, dataRetentionDays, effectiveStatus } from '../../common/workspace-status';
import { Tenant } from '../../entities/public/tenant.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

/**
 * GET /workspace-status (BP-1.7): status and dates for the trial / grace
 * banners and the "Workspace paused" page. Any signed-in member; still
 * available while paused.
 */
@ApiTags('workspace')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('workspace-status')
@UseGuards(JwtAuthGuard)
@AllowWhenPaused()
@AllowWithoutTwoFactor()
@AllowWithoutPasswordChange()
export class WorkspaceStatusController {
  constructor(
    @InjectRepository(Tenant, 'default') private readonly tenants: Repository<Tenant>,
    private readonly limits: WorkspaceLimitsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Workspace status, dates, usage against limits and feature flags' })
  async get() {
    const tenant = await this.tenants.findOne({ where: { id: getContext().tenantId! } });
    if (!tenant) throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
    const status = effectiveStatus(tenant);
    const pausedAt = tenant.pausedAt ?? (status === 'paused' ? (tenant.expiresAt ?? null) : null);
    return {
      status,
      trialEndsAt: tenant.trialEndsAt,
      graceEndsAt: tenant.graceEndsAt,
      pausedAt,
      pauseReason: tenant.pauseReason,
      deletesAt: pausedAt ? new Date(pausedAt.getTime() + dataRetentionDays() * 86_400_000) : null,
      billingUrl: billingUrl(),
      /** BP-1.8: users and storage against the plan limits (max null = no limit). */
      usage: await this.limits.usage(),
      /** BP-1.8: feature flags; a missing flag = on. */
      features: tenant.features ?? {},
    };
  }
}
