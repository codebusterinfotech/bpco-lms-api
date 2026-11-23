// src/modules/internal/internal-workspaces.controller.ts
//
// Workspace endpoints for the marketing API (BP-2.2). Signed calls only
// (InternalAuthGuard, BP-2.1); every call is in internal_call_logs and every
// change also in platform_audit_logs as "internal:<keyId>".
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  Matches,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Request, Response } from 'express';
import { SETTABLE_STATUSES, SettableStatus } from '../workspace/workspace-control.service';
import { InternalAuditInterceptor, InternalAuthGuard } from './internal-auth';
import { InternalWorkspacesService } from './internal-workspaces.service';
import { AuditLogsQueryDto, SignInEventsQueryDto } from '../audit/audit-logs.dto';
import { AuditLogsService } from '../audit/audit-logs.service';

class AdminDto {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  /**
   * DEC-11 rule 3 (BP-3.5): the portal account's bcrypt hash, so the first
   * admin signs in with the same password. Ignored when the email already has
   * an ElevityHub login (its own password stays, DEC-23).
   */
  @IsOptional()
  @Matches(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, { message: 'passwordHash must be a bcrypt hash' })
  passwordHash?: string;
}

/** All three are required; null = no limit (Q2 a: marketing sends the numbers). */
class LimitsDto {
  @ValidateIf((o) => o.maxUsers !== null)
  @IsInt()
  @Min(1)
  maxUsers: number | null;

  @ValidateIf((o) => o.storageGb !== null)
  @IsInt()
  @Min(1)
  storageGb: number | null;

  @IsObject()
  features: Record<string, boolean>;
}

class CreateWorkspaceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  orderId: string;

  /** Workspace name = subdomain; the LMS name rules decide (DEC-14). */
  @IsString()
  @MaxLength(100)
  name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  displayName: string;

  @IsIn(['trial', 'paid'])
  kind: 'trial' | 'paid';

  @IsDefined()
  @ValidateNested()
  @Type(() => AdminDto)
  admin: AdminDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => LimitsDto)
  limits: LimitsDto;

  /** Required for a trial. */
  @ValidateIf((o) => o.kind === 'trial')
  @IsISO8601()
  trialEndsAt?: string;
}

class SetStatusDto {
  @IsIn(SETTABLE_STATUSES)
  status: SettableStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}

/** Only the fields given change; null = no limit. */
class SetLimitsDto {
  @IsOptional()
  @ValidateIf((o) => o.maxUsers !== null)
  @IsInt()
  @Min(1)
  maxUsers?: number | null;

  @IsOptional()
  @ValidateIf((o) => o.storageGb !== null)
  @IsInt()
  @Min(1)
  storageGb?: number | null;

  @IsOptional()
  @IsObject()
  features?: Record<string, boolean>;
}

class LoginTokenDto {
  /** An admin of the workspace; default = the first admin. */
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;
}

type InternalReq = Request & { internalAuth?: { keyId: string } };
const by = (req: InternalReq) => `internal:${req.internalAuth?.keyId ?? 'unknown'}`;

@ApiExcludeController()
@Controller('internal/workspaces')
@UseGuards(InternalAuthGuard)
@UseInterceptors(InternalAuditInterceptor)
export class InternalWorkspacesController {
  constructor(
    private readonly svc: InternalWorkspacesService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /** Allowed and free? Same rules as create (DEC-14). Always 200; ok=false carries code + message. */
  @Get('name-check')
  nameCheck(@Query('name') name: string) {
    return this.svc.checkName(name ?? '');
  }

  /** 201 when created, 200 when this order already created it (DEC-12 rule 6). */
  @Post()
  async create(@Body() dto: CreateWorkspaceDto, @Req() req: InternalReq, @Res({ passthrough: true }) res: Response) {
    const { created, ...out } = await this.svc.create(dto, by(req));
    res.status(created ? 201 : 200);
    return out;
  }

  @Post(':id/status')
  @HttpCode(200)
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetStatusDto, @Req() req: InternalReq) {
    return this.svc.setStatus(id, dto.status, dto.reason, dto.endsAt, by(req));
  }

  @Post(':id/limits')
  @HttpCode(200)
  setLimits(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetLimitsDto, @Req() req: InternalReq) {
    return this.svc.setLimits(id, dto, by(req));
  }

  @Delete(':id')
  @HttpCode(200)
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: InternalReq) {
    return this.svc.remove(id, by(req));
  }

  @Get(':id/usage')
  usage(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.usage(id);
  }

  // ---- audit log, read only, for the super admin (OP71, DEC-186): both tabs with the IP ----

  @Get('platform-sign-ins')
  platformSignIns(@Query() query: SignInEventsQueryDto) {
    return this.auditLogs.platformSignIns(query);
  }

  @Get(':id/audit-logs')
  async auditChanges(@Param('id', ParseUUIDPipe) id: string, @Query() query: AuditLogsQueryDto) {
    return this.auditLogs.changes(await this.svc.schemaOf(id), query, null);
  }

  @Get(':id/sign-ins')
  async auditSignIns(@Param('id', ParseUUIDPipe) id: string, @Query() query: SignInEventsQueryDto) {
    return this.auditLogs.signIns(await this.svc.schemaOf(id), query, null);
  }

  @Post(':id/login-token')
  @HttpCode(200)
  loginToken(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LoginTokenDto) {
    return this.svc.loginToken(id, dto.email);
  }
}
