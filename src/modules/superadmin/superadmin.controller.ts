// src/modules/superadmin/superadmin.controller.ts
import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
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

/** POST /superadmin/tenants/:tenantId/status (BP-1.7). */
class SetTenantStatusDto {
  @ApiProperty({ enum: ['trial', 'active', 'grace', 'paused', 'suspended'] })
  @IsIn(['trial', 'active', 'grace', 'paused', 'suspended'])
  status: 'trial' | 'active' | 'grace' | 'paused' | 'suspended';

  @ApiPropertyOptional({
    description: 'paused: trial_ended | payment_due | cancelled | refunded. suspended: free text (required). Audited.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ description: 'trial / grace end (default: 14 days / 3 days from now)' })
  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}

/** POST /superadmin/tenants/:tenantId/limits (BP-1.8). null = no limit. */
class SetTenantLimitsDto {
  @ApiPropertyOptional({ nullable: true, description: 'Max users (active + invited); null = no limit' })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsers?: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Storage in GB; null = no limit' })
  @IsOptional()
  @IsInt()
  @Min(1)
  storageGb?: number | null;

  @ApiPropertyOptional({ description: 'Feature flags; a missing flag = on' })
  @IsOptional()
  @IsObject()
  features?: Record<string, boolean>;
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

  @Post('tenants/:tenantId/status')
  @HttpCode(200)
  @ApiOperation({ summary: 'Pause, suspend, reactivate or set trial / grace for a workspace (audited)' })
  setTenantStatus(@Param('tenantId') tenantId: string, @Body() dto: SetTenantStatusDto) {
    return this.svc.setTenantStatus(tenantId, dto.status, dto.reason, dto.endsAt);
  }

  @Post('tenants/:tenantId/limits')
  @HttpCode(200)
  @ApiOperation({ summary: 'Set a workspace\'s user / storage limits and feature flags (audited)' })
  setTenantLimits(@Param('tenantId') tenantId: string, @Body() dto: SetTenantLimitsDto) {
    return this.svc.setTenantLimits(tenantId, dto);
  }

  @Post('identities/2fa-reset/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a pending self-serve 2FA reset early (reason audited)' })
  approveTwoFactorReset(@Body() dto: ApproveTwoFactorResetDto) {
    return this.svc.approveTwoFactorReset(dto.email, dto.reason);
  }
}
