// src/modules/auth/controllers/workspace-switch.controller.ts
import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AllowWhenPaused } from '../../../common/workspace-status';
import { MultiWorkspaceOnlyGuard } from '../../../common/single-workspace';
import { AccessTokenPayload } from '../auth.constants';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { CentralAuthService } from '../services/central-auth.service';
import { SessionService } from '../services/session.service';

class SwitchWorkspaceDto {
  @ApiProperty({ description: 'The workspace to open' })
  @IsUUID()
  tenantId: string;
}

/**
 * "Switch workspace" in the learner and admin profile menus (BP-2.3, DEC-20,
 * DEC-23 rule 6). Needs a workspace session; works while that workspace is
 * paused, so its admin can still move to another one.
 */
@ApiTags('auth')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('auth')
@UseGuards(JwtAuthGuard)
@AllowWhenPaused()
export class WorkspaceSwitchController {
  constructor(
    private readonly central: CentralAuthService,
    private readonly sessions: SessionService,
  ) {}

  @Get('my-workspaces')
  @ApiOperation({ summary: 'Workspaces the signed-in person can open (current one marked)' })
  myWorkspaces(@CurrentUser() user: AccessTokenPayload) {
    return this.central.myWorkspaces(user.sub, user.tenant_id);
  }

  @Post('switch-workspace')
  @UseGuards(MultiWorkspaceOnlyGuard) // SW1: nowhere to switch to
  @HttpCode(200)
  @ApiOperation({ summary: 'One-time link into another of your workspaces (no new password)' })
  async switchWorkspace(@CurrentUser() user: AccessTokenPayload, @Body() dto: SwitchWorkspaceDto) {
    const session = await this.sessions.findActiveByJti(user.jti);
    // The way they really signed in carries over, so the other workspace's sign-in setting is checked on it (SEC47).
    return this.central.switchWorkspace(user.sub, user.tenant_id, dto.tenantId, session?.persistent ?? true, session?.authMethod ?? 'password');
  }
}
