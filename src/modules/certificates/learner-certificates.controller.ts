// src/modules/certificates/learner-certificates.controller.ts
import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { LearnerCertificatesService } from './learner-certificates.service';

/** M6 §5 — learner certificate library + download/preview. Any authenticated user (own certs). */
@ApiTags('learner-certificates')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('learner/certificates')
@UseGuards(JwtAuthGuard)
export class LearnerCertificatesController {
  constructor(private readonly svc: LearnerCertificatesService) {}

  @Get()
  @ApiOperation({ summary: 'List my certificates' })
  list(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.list(u.sub, q);
  }

  @Get(':certId/download')
  @ApiOperation({ summary: 'Download my certificate PDF' })
  async download(@CurrentUser() u: AccessTokenPayload, @Param('certId') certId: string, @Res() res: Response) {
    const r = await this.svc.download(certId, u.sub, u.roles ?? []);
    if ('generating' in r) { res.status(202).json({ status: 'generating', retry_after_ms: 5000 }); return; }
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.filename}"`, 'Cache-Control': 'no-store' });
    res.end(r.buffer);
  }

  @Get(':certId/preview.png')
  @ApiOperation({ summary: 'Certificate preview PNG' })
  async preview(@CurrentUser() u: AccessTokenPayload, @Param('certId') certId: string, @Res() res: Response) {
    const r = await this.svc.preview(certId, u.sub, u.roles ?? []);
    if ('generating' in r) { res.status(202).json({ status: 'generating', retry_after_ms: 5000 }); return; }
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' });
    res.end(r.buffer);
  }
}
