import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import type { SignInEventType, SignInFailReason, SignInMethod, SignInResult, SignInSource } from '../../entities/tenant/sign-in-event.entity';
export interface SignInEntry {
    event: SignInEventType;
    result: SignInResult;
    reason?: SignInFailReason | null;
    method?: SignInMethod | null;
    source?: SignInSource | null;
    userId?: string | null;
    email?: string | null;
    attemptNo?: number | null;
    sessionId?: string | null;
    details?: Record<string, unknown> | null;
    ip?: string | null;
    userAgent?: string | null;
}
export declare class SignInEventService {
    private readonly tenantDb;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService);
    record(entry: SignInEntry, schema?: string): Promise<void>;
    recordWith(manager: EntityManager, entry: SignInEntry): Promise<void>;
    recordInEach(entry: SignInEntry, userIdBySchema: Array<{
        schema: string;
        userId: string | null;
    }>): Promise<void>;
    recordPlatform(entry: Omit<SignInEntry, 'userId' | 'attemptNo' | 'sessionId'>): Promise<void>;
    private insert;
    private values;
}
