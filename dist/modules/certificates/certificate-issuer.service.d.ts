import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { NotificationService } from '../notifications/notification.service';
import { AuditService } from '../../common/services/audit.service';
import { CertificateIdService } from './certificate-id.service';
import { CertificatePdfService } from './certificate-pdf.service';
import { CertificateRequestsService, CertOutcome } from './certificate-requests.service';
export declare function certificateVerificationUrl(certId: string): string;
export declare class CertificateIssuerService {
    private readonly tenantDb;
    private readonly notifications;
    private readonly idSvc;
    private readonly pdf;
    private readonly audit;
    private readonly requests;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService, notifications: NotificationService, idSvc: CertificateIdService, pdf: CertificatePdfService, audit: AuditService, requests: CertificateRequestsService);
    verificationUrl(certId: string): string;
    issueForCompletedEnrolment(m: EntityManager, enrolmentId: string): Promise<CertOutcome>;
    private tryIssue;
    private resolveSignatory;
    private renderAndStore;
    private syncIndex;
    reissue(certId: string, body: {
        reason: string;
        notify_learner?: boolean;
    }): Promise<{
        certificate_id_text: any;
        reissue_count: any;
        last_reissued_at: string | null;
        new_learner_name_snapshot: any;
        new_signatory_snapshot: {
            full_name: any;
            designation: any;
        };
        pdf_status: string;
    }>;
    revoke(certId: string, body: {
        reason: string;
    }, actorId: string): Promise<{
        id: any;
        certificate_id_text: any;
        status: string;
        revoked_at: string;
        revoked_by: string;
        revocation_reason: string;
    }>;
    private toRow;
}
