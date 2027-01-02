import { OnModuleDestroy } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { TeamAlertService } from '../../common/services/team-alert.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { CertificateRequestsService } from './certificate-requests.service';
export declare class CertificateRetryService implements OnModuleDestroy {
    private readonly tenantDb;
    private readonly issuer;
    private readonly requests;
    private readonly alerts;
    private readonly tenantRepo;
    private readonly logger;
    private readonly running;
    private dailyRunning;
    constructor(tenantDb: TenantDataSourceService, issuer: CertificateIssuerService, requests: CertificateRequestsService, alerts: TeamAlertService, tenantRepo: Repository<Tenant>);
    onModuleDestroy(): Promise<void>;
    kick(): void;
    isRunning(schema: string): boolean;
    runSchema(schema: string, onlyWaiting: boolean): Promise<void>;
    private retrySchema;
    daily(): Promise<void>;
    private alertLongFailures;
}
