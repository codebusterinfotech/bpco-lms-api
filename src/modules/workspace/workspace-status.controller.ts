// src/modules/workspace/workspace-status.controller.ts
import { WorkspaceLimitsService } from './workspace-limits.service';
import { Controller, ForbiddenException, Get, HttpCode, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { IsNull } from 'typeorm';
import { parseKeys, signJumpToken } from '../../common/internal-signing';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { IdentityService } from '../../database/identity/identity.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { User } from '../../entities/tenant/user.entity';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { MultiWorkspaceOnlyGuard, singleWorkspace } from '../../common/single-workspace';
import { AllowWithoutPasswordChange } from '../../common/decorators/allow-without-password-change.decorator';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-without-two-factor.decorator';
import { AllowWhenPaused, WORKSPACE_ADMIN_ROLES, billingUrl, dataRetentionDays, effectiveStatus } from '../../common/workspace-status';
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
    private readonly tenantDb: TenantDataSourceService,
    private readonly identities: IdentityService,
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
      // SW1: no customer portal behind a single workspace, so no billing link.
      billingUrl: singleWorkspace() ? null : billingUrl(),
      /** BP-1.8: users and storage against the plan limits (max null = no limit). */
      usage: await this.limits.usage(),
      /** BP-1.8: feature flags; a missing flag = on. */
      features: tenant.features ?? {},
    };
  }

  /**
   * POST /workspace-status/billing-link (BP-3.7): a fresh link to the portal
   * that signs the admin in there, valid 30 seconds, once. The portal signs in
   * only the workspace owner's account; anyone else lands on its sign-in page.
   * Without an LMS → marketing key the plain billing link is returned.
   */
  @Post('billing-link')
  @UseGuards(MultiWorkspaceOnlyGuard) // SW1: no customer portal
  @HttpCode(200)
  @ApiOperation({ summary: 'One-time signed link to the customer portal (workspace admins)' })
  async billingLink(@CurrentUser() me: AccessTokenPayload) {
    if (!me.roles.some((r) => WORKSPACE_ADMIN_ROLES.includes(r))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only workspace admins manage plans.' });
    }
    const [key] = [...parseKeys(process.env.INTERNAL_KEYS_TO_MARKETING).entries()];
    if (!key) return { url: billingUrl(), signedIn: false };
    const user = await this.tenantDb.withRepo(User, (r) => r.findOne({ where: { id: me.sub, deletedAt: IsNull() } }));
    const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
    if (!identity) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Please sign in again.' });
    const token = signJumpToken(key[0], key[1], {
      w: me.tenant_id,
      // SEC83: an email a workspace admin set is not proven, so it is not vouched for: a co-admin could
      // move the owner's address onto their own login. Empty never matches an owner, so the portal
      // shows its usual "managed by the workspace owner" message.
      e: identity.emailUnproven ? '' : identity.email,
      i: identity.id, // SEC95: the portal also matches the stored owner login id
      x: Math.floor(Date.now() / 1000) + 30,
      n: randomUUID(),
    });
    const portal = (process.env.PORTAL_BASE_URL || 'https://account.elevityhub.com').replace(/\/+$/, '');
    return { url: `${portal}/auth/lms?t=${encodeURIComponent(token)}`, signedIn: true };
  }
}
