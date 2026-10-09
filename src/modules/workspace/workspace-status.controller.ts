// src/modules/workspace/workspace-status.controller.ts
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
  constructor(@InjectRepository(Tenant, 'default') private readonly tenants: Repository<Tenant>) {}

  @Get()
  @ApiOperation({ summary: 'Workspace status, trial / grace end, pause date and deletion date' })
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
    };
  }
}
