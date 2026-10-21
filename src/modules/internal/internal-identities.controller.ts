// src/modules/internal/internal-identities.controller.ts
//
// Signed internal route for the marketing super admin (BP-6.2, DEC-24 rule 6, DEC-18):
// approve a pending self-serve 2FA reset early. The reason and who did it are
// audited on the marketing side; this call is logged by InternalAuditInterceptor.
import { Body, Controller, HttpCode, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { TwoFactorService } from '../auth/services/two-factor.service';
import { InternalAuditInterceptor, InternalAuthGuard } from './internal-auth';

class ApproveResetDto {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

@ApiExcludeController()
@Controller('internal/identities')
@UseGuards(InternalAuthGuard)
@UseInterceptors(InternalAuditInterceptor)
export class InternalIdentitiesController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Post('2fa-reset/approve')
  @HttpCode(200)
  async approve(@Body() dto: ApproveResetDto): Promise<{ approved: true }> {
    await this.twoFactor.approvePendingReset(dto.email);
    return { approved: true };
  }
}
