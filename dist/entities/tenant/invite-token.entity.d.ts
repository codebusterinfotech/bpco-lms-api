export declare class InviteToken {
    id: string;
    userId: string;
    tokenHash: string;
    tokenLookupHash: string;
    expiresAt: Date;
    usedAt: Date | null;
    invalidatedAt: Date | null;
    createdAt: Date;
    createdBy: string;
}
