import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../../common/services/audit.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { NotificationService } from '../notifications/notification.service';
export interface AudienceChange {
    added: number;
    removed: number;
}
export interface AudienceTicks {
    ticked: string[];
    unticked: string[];
}
export interface AudienceHistoryItem {
    id: string;
    at: string;
    by: string | null;
    ticked: string | null;
    unticked: string | null;
    given: number;
    given_to: string | null;
    taken_back: number;
    taken_back_from: string | null;
}
export declare class AudienceSyncService {
    private readonly tenantDb;
    private readonly notifications;
    private readonly audit;
    private readonly tenantRepo;
    private readonly logger;
    private running;
    constructor(tenantDb: TenantDataSourceService, notifications: NotificationService, audit: AuditService, tenantRepo: Repository<Tenant>);
    sync(m: EntityManager, scope?: {
        courseId?: string;
        userId?: string;
    }, ticks?: AudienceTicks): Promise<AudienceChange>;
    history(courseId: string): Promise<{
        items: AudienceHistoryItem[];
    }>;
    syncAll(): Promise<void>;
    syncTenant(schema: string): Promise<AudienceChange>;
    private names;
    private rowsOf;
}
