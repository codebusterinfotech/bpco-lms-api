// src/modules/settings/tenant-settings.controller.ts
import {
  Body, Controller, Delete, Get, HttpCode, Patch, Post, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { UPLOAD_LIMITS, formatBytes, uploadOptions } from '../../common/upload-limits';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { TenantSettingsService } from './tenant-settings.service';

interface MulterFile { buffer: Buffer; mimetype: string; size: number; originalname: string; }

/** Tenant master settings + branding. Tenant Admin only. */
@ApiTags('tenant-settings')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/tenant-settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class TenantSettingsController {
  constructor(private readonly svc: TenantSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Fetch tenant master settings' })
  get() {
    return this.svc.get();
  }

  @Patch()
  @ApiOperation({ summary: 'Update tenant master settings' })
  patch(@Body() body: Record<string, unknown>, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.patch(body, u.sub);
  }

  @Post('logo')
  @UseInterceptors(
    FileInterceptor(
      'file',
      uploadOptions({
        maxBytes: UPLOAD_LIMITS.tenantLogo,
        label: 'The logo',
        accept: (mt) => mt === 'image/png' || mt === 'image/svg+xml',
        typeMessage: 'The logo must be a PNG or SVG file.',
      }),
    ),
  )
  @ApiOperation({
    summary: `Upload the tenant branding logo (PNG or SVG, ≤${formatBytes(UPLOAD_LIMITS.tenantLogo)})`,
  })
  uploadLogo(@UploadedFile() file: MulterFile | undefined, @CurrentUser() u: AccessTokenPayload) {
    return this.svc.uploadLogo(file, u.sub);
  }

  @Get('logo.png')
  @ApiOperation({ summary: 'Serve the tenant branding logo' })
  async logo(@Res() res: Response) {
    const buf = await this.svc.logoImage();
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=300' });
    res.end(buf);
  }

  @Delete('logo')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the tenant branding logo' })
  async removeLogo(@CurrentUser() u: AccessTokenPayload): Promise<void> {
    await this.svc.removeLogo(u.sub);
  }
}
