export type IdentityStatus = 'active' | 'disabled';
export declare class Identity {
    id: string;
    emailHash: string;
    email: string;
    passwordHash: string | null;
    passwordChangedAt: Date | null;
    mustChangePassword: boolean;
    emailUnproven: boolean;
    totpSecretEnc: string | null;
    totpEnabledAt: Date | null;
    totpRecoveryCodes: string[] | null;
    totpLastStep: string | null;
    totpResetRequestedAt: Date | null;
    totpResetAt: Date | null;
    totpResetCancelHash: string | null;
    failedLoginCount: number;
    lastFailedLoginAt: Date | null;
    lockedUntil: Date | null;
    status: IdentityStatus;
    lastLoginAt: Date | null;
    lastTenantId: string | null;
    createdAt: Date;
    updatedAt: Date;
}
