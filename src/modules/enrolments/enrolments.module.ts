// src/modules/enrolments/enrolments.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../entities/public/tenant.entity';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminEnrolmentsController } from './admin-enrolments.controller';
import { AdminEnrolmentsService } from './admin-enrolments.service';
import { QuizAnalyticsController } from './quiz-analytics.controller';
import { QuizAnalyticsService } from './quiz-analytics.service';
import { EnrolmentRollupService } from './enrolment-rollup.service';
import { DripService } from './drip.service';
import { OverdueService } from './overdue.service';
import { EnrolmentExpiryService } from './enrolment-expiry.service';
import { AuditService } from '../../common/services/audit.service';
import { AudienceSyncService } from './audience-sync.service';

/**
 * M4 §1–§3 — admin enrolment management, intent audit, and quiz analytics.
 * Also owns the shared EnrolmentRollupService + DripService consumed by the
 * learner runtime and quiz submit.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Tenant], 'default'), AuthModule, NotificationsModule, CertificatesModule],
  controllers: [AdminEnrolmentsController, QuizAnalyticsController],
  providers: [
    AdminEnrolmentsService,
    QuizAnalyticsService,
    EnrolmentRollupService,
    DripService,
    OverdueService,
    AudienceSyncService,
    EnrolmentExpiryService,
    RolesGuard,
    AuditService,
  ],
  exports: [EnrolmentRollupService, DripService, AdminEnrolmentsService, AudienceSyncService],
})
export class EnrolmentsModule {}
