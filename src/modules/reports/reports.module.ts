// src/modules/reports/reports.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EnrolmentsModule } from '../enrolments/enrolments.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ScopeService } from './scope.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportExportService } from './report-export.service';
import { ReportExportCleanupService } from './report-export-cleanup.service';
import { MyTeamController } from './my-team.controller';
import { MyTeamService } from './my-team.service';
import { UserDetailController } from './user-detail.controller';
import { UserDetailService } from './user-detail.service';
import { AuditService } from '../../common/services/audit.service';

/**
 * M5 — Participants & Reporting: reports (§4), manager dashboard/team (§6),
 * manager enrolment course picker (§7), and cross-course user detail tabs (§3).
 * All scope-aware via ScopeService (tenant / manager-team / instructor-courses).
 */
@Module({
  imports: [AuthModule, EnrolmentsModule, NotificationsModule],
  controllers: [ReportsController, MyTeamController, UserDetailController],
  providers: [ScopeService, ReportsService, ReportExportService, ReportExportCleanupService, MyTeamService, UserDetailService, RolesGuard, AuditService],
  exports: [ScopeService],
})
export class ReportsModule {}
