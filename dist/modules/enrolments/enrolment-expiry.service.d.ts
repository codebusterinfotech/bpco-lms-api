import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { NotificationService } from '../notifications/notification.service';
import { AdminEnrolmentsService } from './admin-enrolments.service';
export declare class EnrolmentExpiryService {
    private readonly tenantDb;
    private readonly tenantRepo;
    private readonly enrolments;
    private readonly notifications;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, tenantRepo: Repository<Tenant>, enrolments: AdminEnrolmentsService, notifications: NotificationService);
    syncAll(): Promise<void>;
    syncTenant(schema: string): Promise<{
        expired: number;
    }>;
    private applyPolicy;
    private notifyAdmins;
    private rowsOf;
}
