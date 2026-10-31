// src/modules/certificates/certificates.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { ScopeService } from '../reports/scope.service';
import { CertificateIdService } from './certificate-id.service';
import { CertificatePdfService } from './certificate-pdf.service';
import { AuditService } from '../../common/services/audit.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { CertificateAdminService } from './certificate-admin.service';
import { CertificateReportService } from './certificate-report.service';
import { LearnerCertificatesService } from './learner-certificates.service';
import { CertificateAdminController } from './certificate-admin.controller';
import { CertificateReportController } from './certificate-report.controller';
import { LearnerCertificatesController } from './learner-certificates.controller';
import { VerifyController } from './verify.controller';

/**
 * M6 Certificates: admin templates/signatories/actions, issuance report, learner
 * library, and the public verify stub. Issuer is exported so the enrolment
 * rollup can mint a certificate on course completion.
 *
 * ScopeService is provided directly (not via ReportsModule) to avoid an import
 * cycle (Reports → Enrolments → Certificates).
 */
@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [CertificateAdminController, CertificateReportController, LearnerCertificatesController, VerifyController],
  providers: [
    ScopeService,
    CertificateIdService,
    CertificatePdfService,
    BunnyStorageService,
    CertificateIssuerService,
    AuditService,
    CertificateAdminService,
    CertificateReportService,
    LearnerCertificatesService,
    RolesGuard,
  ],
  exports: [CertificateIssuerService],
})
export class CertificatesModule {}
