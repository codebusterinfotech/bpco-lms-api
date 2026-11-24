// src/modules/auth/controllers/two-factor.controller.ts
import { RateLimit } from '../../../common/rate-limit/rate-limit';
import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { AllowWithoutTwoFactor } from '../../../common/decorators/allow-without-two-factor.decorator';
import { IdentityService } from '../../../database/identity/identity.service';
import { getContext } from '../../../common/context/async-context';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { AccessTokenPayload, TRUSTED_DEVICE_COOKIE, twoFactorSettings } from '../auth.constants';
import { AuthService } from '../services/auth.service';
import { TwoFactorService } from '../services/two-factor.service';
import {
  CancelTwoFactorResetDto,
  ConfirmTwoFactorResetDto,
  DisableTwoFactorDto,
  SetupTwoFactorDto,
  EnableTwoFactorDto,
  RequestTwoFactorResetDto,
  VerifyTwoFactorDto,
} from '../dto/two-factor.dto';

@ApiTags('auth')
@Controller('auth/2fa')
// Setting up 2FA must stay possible while the workspace requires it (DEC-24).
@AllowWithoutTwoFactor()
export class TwoFactorController {
  constructor(
    private readonly twoFactor: TwoFactorService,
    private readonly auth: AuthService,
    private readonly identities: IdentityService,
  ) {}

  /**
   * Second step of login: redeem the challenge from /auth/login with a TOTP or
   * recovery code. Public because the caller has no session yet — the challenge
   * token is what proves the password was already accepted.
   */
  @Public()
  @Post('verify')
  @RateLimit('signin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Complete a 2FA login challenge (sets auth cookies)' })
  async verify(
    @Body() dto: VerifyTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, method, keepSignedIn, joiningByInvite, signIn } = await this.twoFactor.verifyChallenge(dto.challengeToken, dto.code);
    if (dto.trustDevice && user.identityId) {
      // "Trust this device": host-only cookie, so trust is per workspace address (DEC-24 Q1 a).
      const { rawToken, maxAgeMs } = await this.identities.createTrustedDevice(
        user.identityId,
        getContext().tenantId!,
        (req.headers['user-agent'] as string) || null,
        twoFactorSettings().trustDays,
      );
      res.cookie(TRUSTED_DEVICE_COOKIE, rawToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: maxAgeMs,
      });
    }
    return this.auth.issueAuthFor(user, req, res, method, keepSignedIn, { joiningByInvite, signIn });
  }

  // ---- self-serve reset: lost phone + lost backup codes (DEC-24) -----------

  @Public()
  @Post('reset/request')
  @RateLimit('reset')
  @HttpCode(200)
  @ApiOperation({ summary: 'Lost phone and codes: prove the password, get a code by email' })
  requestReset(@Body() dto: RequestTwoFactorResetDto, @Req() req: Request) {
    return this.twoFactor.requestReset(dto.email, dto.password, req.ip || '127.0.0.1', dto.captchaToken);
  }

  @Public()
  @Post('reset/confirm')
  @RateLimit('reset')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm with the emailed code: 2FA is removed after the waiting period' })
  confirmReset(@Body() dto: ConfirmTwoFactorResetDto) {
    return this.twoFactor.confirmReset(dto.email, dto.code);
  }

  @Public()
  @Post('reset/cancel')
  @RateLimit('reset')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a scheduled 2FA reset (link from the email)' })
  cancelReset(@Body() dto: CancelTwoFactorResetDto) {
    return this.twoFactor.cancelReset(dto.token);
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
  @RateLimit('password')
  @HttpCode(200)
  @ApiOperation({ summary: 'Start 2FA enrolment — returns the QR code and seed' })
  setup(@Body() dto: SetupTwoFactorDto, @CurrentUser() user: AccessTokenPayload) {
    return this.twoFactor.setup(user.sub, dto.password, user.jti);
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
  @RateLimit('password')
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
  @RateLimit('password')
  @HttpCode(200)
  @ApiOperation({ summary: 'Replace the unused recovery codes (requires the current password)' })
  regenerate(@Body() dto: DisableTwoFactorDto, @CurrentUser() user: AccessTokenPayload) {
    return this.twoFactor.regenerateRecoveryCodes(user.sub, dto.password);
  }
}
