// src/modules/reports/reports.controller.ts
import { Controller, Get, Post, Param, Body, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ReportsService } from './reports.service';
import { ReportExportService } from './report-export.service';

/** M5 §4 — reporting endpoints (scope-aware: tenant / manager-team / instructor-courses). */
@ApiTags('reports')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tenant_admin', 'manager', 'instructor')
export class ReportsController {
  constructor(
    private readonly svc: ReportsService,
    private readonly exports: ReportExportService,
  ) {}

  @Get('compliance-snapshot')
  @ApiOperation({ summary: 'Reports Hub KPI snapshot' })
  compliance(@CurrentUser() u: AccessTokenPayload) {
    return this.svc.complianceSnapshot(u);
  }

  @Get('learner-progress')
  @ApiOperation({ summary: 'Learner progress report' })
  learnerProgress(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.learnerProgress(u, q);
  }

  @Get('department-summary')
  @ApiOperation({ summary: 'Department summary report (admin only)' })
  departmentSummary(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.departmentSummary(u, q);
  }

  @Get('overdue-at-risk')
  @ApiOperation({ summary: 'Overdue and at-risk report' })
  overdueAtRisk(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.overdueAtRisk(u, q);
  }

  @Get('quiz-performance')
  @ApiOperation({ summary: 'Quiz performance report (aggregate/attempts)' })
  quizPerformance(@CurrentUser() u: AccessTokenPayload, @Query() q: Record<string, unknown>) {
    return this.svc.quizPerformance(u, q);
  }

  // ---- §5 CSV export lifecycle ---------------------------------------------

  @Get('exports')
  @ApiOperation({ summary: 'Caller recent CSV exports' })
  listExports(@CurrentUser() u: AccessTokenPayload) {
    return this.exports.list(u);
  }

  @Get('exports/:id')
  @ApiOperation({ summary: 'Poll a CSV export job' })
  getExport(@CurrentUser() u: AccessTokenPayload, @Param('id') id: string) {
    return this.exports.get(u, id);
  }

  @Get('exports/:id/download')
  @ApiOperation({ summary: 'Get a download URL for a ready export' })
  downloadExport(@CurrentUser() u: AccessTokenPayload, @Param('id') id: string) {
    return this.exports.download(u, id);
  }

  @Get('exports/:id/file')
  @ApiOperation({ summary: 'Stream the generated CSV file' })
  async fileExport(@CurrentUser() u: AccessTokenPayload, @Param('id') id: string, @Res() res: Response) {
    const { buffer, filename } = await this.exports.file(u, id);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(buffer.length),
    });
    res.end(buffer);
  }

  @Post(':reportType/exports')
  @ApiOperation({ summary: 'Enqueue a CSV export for a report' })
  createExport(@CurrentUser() u: AccessTokenPayload, @Param('reportType') reportType: string, @Body() filters: Record<string, unknown>) {
    return this.exports.create(u, reportType, filters ?? {});
  }
}
