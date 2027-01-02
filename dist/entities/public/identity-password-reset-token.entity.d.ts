export declare class IdentityPasswordResetToken {
    id: string;
    identityId: string;
    tokenHash: string;
    expiresAt: Date;
    usedAt: Date | null;
    createdAt: Date;
}
