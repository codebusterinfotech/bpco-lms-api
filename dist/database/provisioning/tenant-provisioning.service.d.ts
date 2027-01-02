import { DataSource } from 'typeorm';
import { Tenant, TenantKind } from '../../entities/public/tenant.entity';
import { IdentityService } from '../identity/identity.service';
export interface ProvisionTenantInput {
    subdomain: string;
    name: string;
    kind: TenantKind;
    planId?: string | null;
    authMode?: 'password_only' | 'google_only' | 'both';
    firstAdminEmail: string;
    firstAdminName: string;
    firstAdminPasswordHash?: string | null;
    expiresAt?: Date | null;
    orderId?: string | null;
    status?: 'trial' | 'active';
    trialEndsAt?: Date | null;
    limits?: {
        maxUsers: number | null;
        storageGb: number | null;
        features: Record<string, boolean>;
    };
}
export declare class TenantProvisioningService {
    private readonly ds;
    private readonly identities;
    private readonly logger;
    constructor(ds: DataSource, identities: IdentityService);
    static schemaNameFor(subdomain: string): string;
    provision(input: ProvisionTenantInput): Promise<Tenant>;
}
