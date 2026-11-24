// src/modules/org/profile.controller.ts
import { RateLimit } from '../../../common/rate-limit/rate-limit';
import {
  Body,
  Controller,
  HttpCode,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { ProfileService } from '../services/profile.service';
import {
  ChangePasswordDto,
  ConfirmPasswordOtpDto,
  RequestPasswordChangeDto,
  UpdateMeDto,
} from '../dto/profile.dto';
import { PasswordResetService } from '../../auth/services/password-reset.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import { AllowWithoutPasswordChange } from '../../../common/decorators/allow-without-password-change.decorator';

@ApiTags('me')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('me')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(
    private readonly svc: ProfileService,
    private readonly passwordReset: PasswordResetService,
    private readonly signInEvents: SignInEventService,
  ) {}

  @Patch()
  @ApiOperation({ summary: 'Update own editable profile fields' })
  updateMe(@Body() dto: UpdateMeDto) {
    return this.svc.updateMe(dto);
  }

  @Post('change-password')
  @RateLimit('password')
  @AllowWithoutPasswordChange()
  @HttpCode(204)
  @ApiOperation({ summary: 'Change own password (revokes other sessions)' })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AccessTokenPayload,
  ): Promise<void> {
    await this.svc.changePassword(dto, user.jti);
  }

  /**
   * Change your own password without knowing it: we email either a reset link
   * or a 6-digit code to the address on the account.
   */
  @Post('password-change/request')
  @RateLimit('reset')
  @AllowWithoutPasswordChange()
  @HttpCode(200)
  @ApiOperation({ summary: 'Email yourself a password-reset link or OTP' })
  async requestPasswordChange(
    @Body() dto: RequestPasswordChangeDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    const sent = dto.method === 'otp'
      ? await this.passwordReset.sendResetOtp(user.sub)
      : await this.passwordReset.sendResetLink(user.sub);
    // Own change only (the link sender is shared with admin resets, which stay in the audit log).
    await this.signInEvents.record({
      event: 'password_change_code_sent',
      result: 'success',
      method: dto.method === 'otp' ? 'code' : 'link',
      userId: user.sub,
    });
    return sent;
  }

  @Post('password-change/confirm-otp')
  @RateLimit('reset')
  @AllowWithoutPasswordChange()
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a new password with the emailed OTP (revokes all sessions)' })
  async confirmPasswordOtp(
    @Body() dto: ConfirmPasswordOtpDto,
    @CurrentUser() user: AccessTokenPayload,
  ): Promise<void> {
    await this.passwordReset.confirmOtp(user.sub, dto.otp, dto.newPassword);
  }
}
