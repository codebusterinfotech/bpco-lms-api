// src/modules/certificates/certificate-admin.controller.ts
import {
  Controller, Get, Post, Patch, Delete, Param, Body, Query, Res, UseGuards, UseInterceptors, UploadedFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { LimitedUpload } from '../../common/interceptors/limited-upload.interceptor';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { CertificateAdminService } from './certificate-admin.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { CertificatePdfService } from './certificate-pdf.service';
import {
  CreateSignatoryDto,
  ReissueCertificateDto,
  RevokeCertificateDto,
  UpdateCertificateTemplateDto,
  UpdateSignatoryDto,
} from './dto/certificate-admin.dto';

interface MulterFile { buffer: Buffer; mimetype: string; size: number; originalname: string; }

@ApiTags('certificates-admin')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin')
export class CertificateAdminController {
  constructor(
    private readonly svc: CertificateAdminService,
    private readonly issuer: CertificateIssuerService,
    private readonly pdf: CertificatePdfService,
  ) {}

  @Get('certificate-templates')
  @ApiOperation({ summary: 'Fetch tenant certificate template' })
  getTemplate() { return this.svc.getTemplate(); }

  @Patch('certificate-templates')
  @ApiOperation({ summary: 'Update tenant certificate template' })
  patchTemplate(@Body() body: UpdateCertificateTemplateDto) { return this.svc.patchTemplate(body as Record<string, unknown>); }

  @Get('certificate-templates/preview')
  @ApiOperation({ summary: 'Live template preview PNG' })
  async preview(
    @Query('sample_learner_name') learner: string | undefined,
    @Query('sample_course_title') course: string | undefined,
    @Res() res: Response,
  ) {
    const tpl = await this.svc.getTemplate();
    const sig = tpl.default_signatory;
    const signatureKey = sig?.has_signature ? await this.svc.defaultSignatureKey() : null;
    const logoKey = tpl.logo_url ? await this.svc.brandingLogoKey() : null;
    const png = await this.pdf.renderPreviewPng({
      certificateIdText: 'CERT-PREVIEW-2026-000000',
      title: tpl.title, 
      subtitle: tpl.subtitle, 
      secondaryLine: tpl.secondary_line,
      learnerName: learner || 'Priya Sharma', 
      courseTitle: course || 'Data Privacy and DPDPA',
      issuedAt: new Date(), 
      expiresAt: null,
      signatoryName: sig?.full_name ?? null, 
      signatoryDesignation: sig?.designation ?? null,
      signatureImagePath: signatureKey,
      logoImagePath: logoKey,
      primaryColorHex: tpl.primary_color_hex,
      tenantName: 'Preview', 
      verificationUrl: this.issuer.verificationUrl('CERT-PREVIEW-2026-000000'),
      timeZone: await this.svc.timeZone(), // OP224
    });
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' });
    res.end(png);
  }

  @Get('certificate-requests/summary')
  @ApiOperation({ summary: 'Certificates waiting for a signatory or failed, for the admin notice (LF6)' })
  waitingSummary() { return this.svc.waitingSummary(); }

  @Get('certificate-signatories')
  @ApiOperation({ summary: 'List signatories' })
  listSignatories(@Query('include_archived') includeArchived?: string) {
    return this.svc.listSignatories(includeArchived === 'true');
  }

  @Post('certificate-signatories')
  @ApiOperation({ summary: 'Create signatory' })
  createSignatory(@Body() body: CreateSignatoryDto) { return this.svc.createSignatory(body as unknown as Record<string, unknown>); }

  @Patch('certificate-signatories/:id')
  @ApiOperation({ summary: 'Update signatory' })
  patchSignatory(@Param('id') id: string, @Body() body: UpdateSignatoryDto) { return this.svc.patchSignatory(id, body as Record<string, unknown>); }

  @Post('certificate-signatories/:id/signature')
  @UseInterceptors(
    LimitedUpload('signature', {
      label: 'The signature image',
      accept: (mt) => mt === 'image/png',
      typeMessage: 'The signature must be a PNG file.',
    }),
  )
  @ApiOperation({
    summary: 'Upload signature PNG (size limit from the platform settings, LF83)',
  })
  uploadSignature(@Param('id') id: string, @UploadedFile() file?: MulterFile) { return this.svc.uploadSignature(id, file); }

  @Get('certificate-signatories/:id/signature.png')
  @ApiOperation({ summary: 'Serve the signature PNG' })
  async signature(@Param('id') id: string, @Res() res: Response) {
    const buf = await this.svc.signatureImage(id);
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' });
    res.end(buf);
  }

  @Delete('certificate-signatories/:id')
  @ApiOperation({ summary: 'Archive signatory' })
  archiveSignatory(@Param('id') id: string) { return this.svc.archiveSignatory(id); }


  @Post('certificates/:id/reissue')
  @ApiOperation({ summary: 'Re-issue a certificate' })
  reissue(@Param('id') id: string, @Body() body: ReissueCertificateDto) {
    return this.issuer.reissue(id, body);
  }

  @Post('certificates/:id/revoke')
  @ApiOperation({ summary: 'Revoke a certificate' })
  revoke(@Param('id') id: string, @Body() body: RevokeCertificateDto, @CurrentUser() u: AccessTokenPayload) {
    return this.issuer.revoke(id, body, u.sub);
  }
}
