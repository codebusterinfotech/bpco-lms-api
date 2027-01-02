export declare class IdentityTrustedDevice {
    id: string;
    identityId: string;
    tenantId: string;
    tokenHash: string;
    userAgent: string | null;
    createdAt: Date;
    expiresAt: Date;
    lastUsedAt: Date | null;
    revokedAt: Date | null;
}
