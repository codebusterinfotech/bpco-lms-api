// src/modules/users/me.controller.ts
import { AllowWhenPaused } from '../../common/workspace-status';
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags, ApiBearerAuth, ApiCookieAuth } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';
import { AllowWithoutTwoFactor } from '../../common/decorators/allow-without-two-factor.decorator';
import { AllowWithoutPasswordChange } from '../../common/decorators/allow-without-password-change.decorator';

@ApiTags('me')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('me')
// /me must work for an admin who still has to set up required 2FA (DEC-24).
@AllowWithoutTwoFactor()
@AllowWithoutPasswordChange()
@AllowWhenPaused()
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Current authenticated user + tenant + permissions' })
  me(@CurrentUser() user: AccessTokenPayload) {
    return this.users.me(user.sub, user.tenant_id);
  }
}
