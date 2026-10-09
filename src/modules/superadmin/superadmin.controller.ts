// src/modules/superadmin/superadmin.controller.ts
import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { SuperadminGuard } from './superadmin.guard';
import { SuperadminService } from './superadmin.service';

class ApproveTwoFactorResetDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ description: 'Why the reset is approved early (audited)' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

/** Platform-superadmin maintenance surface (M4 §9). Not part of the tenant role system. */
@ApiTags('superadmin')
@ApiSecurity('superadmin-token')
@Controller('superadmin')
@UseGuards(SuperadminGuard)
export class SuperadminController {
  constructor(private readonly svc: SuperadminService) {}

  @Post('tenants/:tenantId/quizzes/:quizId/recompute-stats')
  @HttpCode(200)
  @ApiOperation({ summary: 'Recompute a quiz\'s cached analytics from scratch' })
  recompute(@Param('tenantId') tenantId: string, @Param('quizId') quizId: string) {
    return this.svc.recomputeQuizStats(tenantId, quizId);
  }

  @Post('identities/2fa-reset/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a pending self-serve 2FA reset early (reason audited)' })
  approveTwoFactorReset(@Body() dto: ApproveTwoFactorResetDto) {
    return this.svc.approveTwoFactorReset(dto.email, dto.reason);
  }
}
