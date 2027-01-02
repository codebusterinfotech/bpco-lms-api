import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuthMethod, ClientPlatform, RevokedReason, Session } from '../../../entities/tenant/session.entity';
import { RoleName } from '../../../entities/tenant/user-role.entity';
export interface CreateSessionInput {
    id?: string;
    userId: string;
    accessTokenJti: string;
    refreshTokenHash: string;
    clientPlatform: ClientPlatform;
    ipAddress: string;
    userAgent?: string | null;
    expiresAt: Date;
    authMethod: AuthMethod;
    persistent: boolean;
}
export declare class SessionService {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    createWithCap(input: CreateSessionInput): Promise<Session>;
    findActiveByJti(jti: string): Promise<Session | null>;
    findActiveWithRoles(jti: string): Promise<{
        session: Session;
        roles: RoleName[];
    } | null>;
    findActiveByRefreshHash(hash: string): Promise<Session | null>;
    activeIdInSchema(schema: string, jti: string): Promise<string | null>;
    isLiveInSchema(schema: string, id: string): Promise<boolean>;
    hasRoleInSchema(schema: string, userId: string, roles: string[]): Promise<boolean>;
    findActiveById(id: string): Promise<Session | null>;
    findActiveByPreviousRefreshHash(hash: string): Promise<Session | null>;
    rotate(session: Session, newJti: string, newRefreshHash: string, newExpiresAt: Date): Promise<void>;
    revokeByJti(jti: string, reason: RevokedReason): Promise<void>;
    revokeAllForUser(userId: string, reason: RevokedReason): Promise<void>;
    sweepExpired(): Promise<void>;
}
