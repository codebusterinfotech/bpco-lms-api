// src/modules/auth/central-auth.controller.ts
import { RateLimit } from '../../../common/rate-limit/rate-limit';
import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { MultiWorkspaceOnlyGuard } from '../../../common/single-workspace';
import { CentralAuthService } from '../services/central-auth.service';
import { CentralLoginDto } from '../dto/central-login.dto';
import { WorkspacePickerDto, PickerOptionsDto } from '../dto/workspace-picker.dto';

/**
 * Central auth surface — served from the root domain (elevityhub.com) with no
 * tenant context. Resolves the user's workspace(s) and hands off to the tenant
 * subdomain via the exchange flow (api-spec §7).
 * SW1: not found in single-workspace mode (people sign in with POST /auth/login).
 */
@ApiTags('auth')
@Controller('auth')
@UseGuards(MultiWorkspaceOnlyGuard)
export class CentralAuthController {
  constructor(private readonly central: CentralAuthService) {}

  @Public()
  @Post('central-login')
  @RateLimit('signin')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Central login — resolve workspace(s) by email across tenants',
  })
  centralLogin(@Body() dto: CentralLoginDto, @Req() req: Request) {
    return this.central.centralLogin(
      dto.email,
      dto.password,
      req.ip || '127.0.0.1',
      dto.captchaToken,
      dto.keepSignedIn ?? true,
    );
  }

  @Public()
  @Post('workspace-picker')
  @RateLimit('signin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Select a workspace; returns an exchange token' })
  workspacePicker(@Body() dto: WorkspacePickerDto) {
    return this.central.workspacePicker(dto.pickerToken, dto.tenantId);
  }

  @Public()
  @Post('picker-options')
  @RateLimit('signin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Workspaces behind a picker token (after Google sign-in on app.)' })
  pickerOptions(@Body() dto: PickerOptionsDto) {
    return this.central.pickerOptions(dto.pickerToken);
  }
}
