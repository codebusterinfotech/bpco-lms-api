// src/modules/superadmin/superadmin.controller.ts
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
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

/** POST /superadmin/reserved-names (BP-1.9). System words live in code and can't be added here. */
class AddReservedNameDto {
  @ApiProperty({ description: 'lower-case letters, numbers, hyphen; 2 to 30' })
  @IsString()
  @Matches(/^[a-z0-9-]{2,30}$/, { message: 'Use 2 to 30 lowercase letters, numbers or hyphens.' })
  name: string;

  @ApiProperty({ enum: ['brand', 'abuse'] })
  @IsIn(['brand', 'abuse'])
  group: 'brand' | 'abuse';

  @ApiPropertyOptional({ description: 'abuse only: also block the word inside longer names (4+ letters)' })
  @IsOptional()
  @IsBoolean()
  matchAnywhere?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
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

  // ---- workspace names (BP-1.9, DEC-14) ----------------------------------------

  @Get('names/check')
  @ApiOperation({ summary: 'Is this workspace name allowed and free? (same answer the portal will get)' })
  checkName(@Query('name') name: string) {
    return this.svc.checkName(name ?? '');
  }

  @Get('reserved-names')
  @ApiOperation({ summary: 'Reserved workspace names by group' })
  listReservedNames() {
    return this.svc.listReservedNames();
  }

  @Post('reserved-names')
  @HttpCode(201)
  @ApiOperation({ summary: 'Reserve a brand / abuse word (audited)' })
  addReservedName(@Body() dto: AddReservedNameDto) {
    return this.svc.addReservedName(dto);
  }

  @Delete('reserved-names/:name')
  @HttpCode(200)
  @ApiOperation({ summary: 'Free an abuse word (system and brand words are protected; audited)' })
  removeReservedName(@Param('name') name: string) {
    return this.svc.removeReservedName(name);
  }

  @Post('identities/2fa-reset/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a pending self-serve 2FA reset early (reason audited)' })
  approveTwoFactorReset(@Body() dto: ApproveTwoFactorResetDto) {
    return this.svc.approveTwoFactorReset(dto.email, dto.reason);
  }
}
