// src/modules/auth/controllers/two-factor.controller.ts
import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { AccessTokenPayload } from '../auth.constants';
import { AuthService } from '../services/auth.service';
import { TwoFactorService } from '../services/two-factor.service';
import {
  DisableTwoFactorDto,
  EnableTwoFactorDto,
  VerifyTwoFactorDto,
} from '../dto/two-factor.dto';

@ApiTags('auth')
@Controller('auth/2fa')
export class TwoFactorController {
  constructor(
    private readonly twoFactor: TwoFactorService,
    private readonly auth: AuthService,
  ) {}

  /**
   * Second step of login: redeem the challenge from /auth/login with a TOTP or
   * recovery code. Public because the caller has no session yet — the challenge
   * token is what proves the password was already accepted.
   */
  @Public()
  @Post('verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Complete a 2FA login challenge (sets auth cookies)' })
  async verify(
    @Body() dto: VerifyTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.twoFactor.verifyChallenge(dto.challengeToken, dto.code);
    return this.auth.issueAuthFor(user, req, res);
  }

  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth('elevity_auth')
  @ApiBearerAuth()
  @Get('status')
  @ApiOperation({ summary: 'Whether 2FA is on for the current user' })
  status(@CurrentUser() user: AccessTokenPayload) {
    return this.twoFactor.status(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth('elevity_auth')
  @ApiBearerAuth()
  @Post('setup')
  @HttpCode(200)
  @ApiOperation({ summary: 'Start 2FA enrolment — returns the QR code and seed' })
  setup(@CurrentUser() user: AccessTokenPayload) {
    return this.twoFactor.setup(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth('elevity_auth')
  @ApiBearerAuth()
  @Post('enable')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm enrolment with a code — returns recovery codes (shown once)' })
  enable(@Body() dto: EnableTwoFactorDto, @CurrentUser() user: AccessTokenPayload) {
    return this.twoFactor.enable(user.sub, dto.code);
  }

  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth('elevity_auth')
  @ApiBearerAuth()
  @Post('disable')
  @HttpCode(204)
  @ApiOperation({ summary: 'Turn 2FA off (requires the current password)' })
  async disable(
    @Body() dto: DisableTwoFactorDto,
    @CurrentUser() user: AccessTokenPayload,
  ): Promise<void> {
    await this.twoFactor.disable(user.sub, dto.password);
  }

  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth('elevity_auth')
  @ApiBearerAuth()
  @Post('recovery-codes')
  @HttpCode(200)
  @ApiOperation({ summary: 'Replace the unused recovery codes (requires the current password)' })
  regenerate(@Body() dto: DisableTwoFactorDto, @CurrentUser() user: AccessTokenPayload) {
    return this.twoFactor.regenerateRecoveryCodes(user.sub, dto.password);
  }
}
