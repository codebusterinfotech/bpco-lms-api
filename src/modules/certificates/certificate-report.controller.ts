// src/modules/certificates/certificate-report.controller.ts
import { Controller, Get, Post, Body, Query, HttpCode, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { CertificateReportService } from './certificate-report.service';
import { CertIssuanceExportDto } from './dto/certificate-admin.dto';

/** M6 §4 — certificate-issuance report (Reports Hub 5th tile). Scope-aware. */
@ApiTags('certificates-report')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'manager', 'instructor')
export class CertificateReportController {
  constructor(private readonly svc: CertificateReportService) {}

  @Get('certificate-issuance')
  @ApiOperation({ summary: 'Certificate issuance report' })
  list(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.list(u, q);
  }

  @Post('certificate-issuance/exports')
  @HttpCode(202)
  @ApiOperation({ summary: 'Queue a certificate-issuance CSV export' })
  export(@CurrentUser() u: AccessTokenPayload, @Body() body: CertIssuanceExportDto) {
    return this.svc.createExport(u, (body.filters ?? {}) as Record<string, unknown>);
  }
}
