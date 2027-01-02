import { EntityManager, Repository } from 'typeorm';
import { MailService } from '../../common/services/mail.service';
import { IdentityService } from '../../database/identity/identity.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
export declare const USERS_HOLDING_A_PLACE_SQL = "SELECT count(*)::int AS n FROM users WHERE deleted_at IS NULL AND status IN ('active','pending_invite','locked')";
export interface WorkspaceUsage {
    users: {
        used: number;
        max: number | null;
    };
    storage: {
        usedBytes: number;
        maxBytes: number | null;
    };
}
export declare class WorkspaceLimitsService {
    private readonly tenants;
    private readonly tenantDb;
    private readonly identities;
    private readonly mail;
    private readonly logger;
    constructor(tenants: Repository<Tenant>, tenantDb: TenantDataSourceService, identities: IdentityService, mail: MailService);
    private tenant;
    usersUsed(m?: EntityManager): Promise<number>;
    storageUsed(m?: EntityManager): Promise<number>;
    usage(): Promise<WorkspaceUsage>;
    roomForUsers(count?: number, m?: EntityManager): Promise<boolean>;
    assertRoomForUsers(count?: number, m?: EntityManager): Promise<void>;
    userLimitMessage(): Promise<string>;
    assertRoomForBytes(bytes: number): Promise<void>;
    featureOn(name: string): Promise<boolean>;
    checkWarning(kind: 'users' | 'storage'): Promise<void>;
}
