// src/modules/auth/auth.controller.ts
import { AllowWhenPaused } from '../../../common/workspace-status';
import { RateLimit } from '../../../common/rate-limit/rate-limit';
import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { AllowWithoutTwoFactor } from '../../../common/decorators/allow-without-two-factor.decorator';
import { AllowWithoutPasswordChange } from '../../../common/decorators/allow-without-password-change.decorator';
import { AuthService } from '../services/auth.service';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { LoginDto } from '../dto/login.dto';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { ExchangeTokenDto } from '../dto/exchange-token.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @RateLimit('signin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Authenticate with email + password (sets auth cookies)' })
  login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.login(dto.email, dto.password, req, res, dto.captchaToken, dto.keepSignedIn ?? true);
  }

  @Public()
  @Post('refresh')
  @RateLimit('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotate access + refresh tokens using the refresh cookie' })
  refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.refresh(req, res);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'End the current session (idempotent; clears cookies)' })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(req, res);
  }

  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth('elevity_auth')
  @ApiBearerAuth()
  @Post('logout-all')
  @AllowWithoutTwoFactor()
  @AllowWithoutPasswordChange()
  @AllowWhenPaused()
  @HttpCode(204)
  @ApiOperation({ summary: 'End all of the current user’s sessions' })
  async logoutAll(@Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logoutAll(res);
  }

  @Public()
  @Post('exchange')
  @RateLimit('signin')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exchange a central-login token for a tenant session (sets cookies)',
  })
  exchange(
    @Body() dto: ExchangeTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.exchange(dto.exchangeToken, req, res);
  }

  @Public()
  @Post('forgot-password')
  @RateLimit('reset')
  @HttpCode(200)
  @ApiOperation({ summary: 'Request a password reset link (always 200)' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto.email);
  }

  @Public()
  @Post('reset-password')
  @RateLimit('reset')
  @HttpCode(200)
  @ApiOperation({ summary: 'Complete a password reset; revokes all sessions' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.newPassword);
  }
}
