import { OnModuleDestroy } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { IdentityService } from '../../database/identity/identity.service';
import { MailService } from '../../common/services/mail.service';
export type CertOutcome = {
    status: 'none';
} | {
    status: 'issued';
    certificateId: string;
} | {
    status: 'waiting';
    reason: 'no_signatory';
} | {
    status: 'failed';
    reason: 'no_template' | 'error';
    error?: string;
};
export type LearnerCertState = 'none' | 'preparing' | 'issued';
export declare class CertificateRequestsService implements OnModuleDestroy {
    private readonly tenantDb;
    private readonly identities;
    private readonly mail;
    private readonly logger;
    private readonly sending;
    constructor(tenantDb: TenantDataSourceService, identities: IdentityService, mail: MailService);
    onModuleDestroy(): Promise<void>;
    record(m: EntityManager, enrolmentId: string, outcome: CertOutcome): Promise<void>;
    private noticeAdminsOnce;
    private sendWaitingMail;
    clearNoticeIfNothingWaits(m: EntityManager): Promise<void>;
    counts(m: EntityManager): Promise<{
        waiting: number;
        failed: number;
    }>;
    learnerState(m: EntityManager, enrolmentId: string): Promise<LearnerCertState>;
    open(schema: string, onlyWaiting: boolean): Promise<string[]>;
}
