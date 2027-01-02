import { DataSource, EntityManager } from 'typeorm';
import { Identity } from '../../entities/public/identity.entity';
import { IdentityLogin, IdentityLoginProvider } from '../../entities/public/identity-login.entity';
import { RevokedReason } from '../../entities/tenant/session.entity';
import { TenantDataSourceService } from '../tenant-data-source.factory';
export interface Membership {
    tenantId: string;
    tenantUserId: string;
    membershipStatus: string;
    subdomain: string;
    schemaName: string;
    tenantName: string;
    tenantStatus: string;
    logoUrl: string | null;
    primaryColor: string;
}
export declare class IdentityService {
    private readonly ds;
    private readonly tenantDb;
    private readonly logger;
    constructor(ds: DataSource, tenantDb: TenantDataSourceService);
    private repo;
    findByEmail(email: string, m?: EntityManager): Promise<Identity | null>;
    findById(id: string, m?: EntityManager): Promise<Identity | null>;
    findForTenantUser(tenantUserId: string): Promise<Identity | null>;
    findOrCreate(m: EntityManager, email: string, passwordHash?: string | null): Promise<{
        identity: Identity;
        created: boolean;
    }>;
    clearUnprovenLogin(m: EntityManager, identity: Identity): Promise<Identity>;
    setPasswordInTransaction(m: EntityManager, identityId: string, passwordHash: string): Promise<void>;
    isLocked(identity: Identity): boolean;
    recordFailedPassword(identityId: string): Promise<boolean>;
    touchDevice(identityId: string, tokenHash: string): Promise<boolean>;
    hasDevices(identityId: string): Promise<boolean>;
    addDevice(identityId: string, tokenHash: string, userAgent: string | null): Promise<void>;
    clearFailures(identityId: string): Promise<void>;
    stampLogin(identityId: string): Promise<void>;
    update(identityId: string, patch: Partial<Identity>): Promise<void>;
    setPassword(identityId: string, passwordHash: string, revokeReason: RevokedReason, keepJti?: string): Promise<void>;
    adminSetPassword(identityId: string, passwordHash: string, mustChange: boolean): Promise<void>;
    memberships(identityId: string, m?: EntityManager): Promise<Membership[]>;
    memberSchemas(identityId: string): Promise<Array<{
        schema: string;
        userId: string;
        tenantId: string;
    }>>;
    revokeAllSessions(identityId: string, reason: RevokedReason, keepJti?: string): Promise<void>;
    findLogin(provider: IdentityLoginProvider, subject: string, tenantId?: string | null): Promise<IdentityLogin | null>;
    loginsFor(identityId: string, provider: IdentityLoginProvider): Promise<IdentityLogin[]>;
    linkLogin(identityId: string, provider: IdentityLoginProvider, subject: string, tenantId?: string | null): Promise<void>;
    touchLogin(loginId: string): Promise<void>;
    createResetToken(identityId: string): Promise<{
        rawToken: string;
        expiresInMin: number;
    }>;
    consumeResetToken(rawToken: string): Promise<string | null>;
    createTrustedDevice(identityId: string, tenantId: string, userAgent: string | null, days: number): Promise<{
        rawToken: string;
        maxAgeMs: number;
    }>;
    isTrustedDevice(identityId: string, tenantId: string, rawToken: string | undefined): Promise<boolean>;
    revokeTrustedDevices(identityId: string): Promise<void>;
    claimTwoFactorUse(identityId: string, use: {
        step: string;
    } | {
        codesBefore: string[];
        codesAfter: string[];
    }): Promise<boolean>;
    clearTwoFactor(identityId: string): Promise<void>;
    scheduleTwoFactorReset(identityId: string, waitHours: number): Promise<{
        cancelToken: string;
        resetAt: Date;
    }>;
    cancelTwoFactorReset(cancelToken: string): Promise<Identity | null>;
    finalizeDueReset(identity: Identity): Promise<Identity>;
    finalizeAllDueResets(onDone?: (identityId: string) => Promise<void>): Promise<number>;
    signInRequirements(tenantUserId: string, roles: string[], authMethod: string | null | undefined): Promise<{
        passwordChangeRequired: boolean;
        twoFactorSetupRequired: boolean;
    }>;
    twoFactorSetupRequired(tenantUserId: string, roles: string[]): Promise<boolean>;
    workspaceAdminEmails(schemaName: string, excludeIdentityId: string): Promise<string[]>;
    private hash;
}
