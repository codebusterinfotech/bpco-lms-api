export type ClientPlatform = 'web' | 'android' | 'ios';
export type RevokedReason = 'user_logout' | 'evicted_oldest' | 'user_revoked' | 'admin_revoked' | 'expired' | 'suspended' | 'email_changed' | 'user_deactivated' | 'password_changed_self' | 'password_set_by_admin' | 'refresh_reuse';
export type AuthMethod = 'password' | 'google' | 'sso';
export declare class Session {
    id: string;
    userId: string;
    accessTokenJti: string;
    refreshTokenHash: string;
    clientPlatform: ClientPlatform;
    deviceLabel: string | null;
    ipAddress: string;
    ipCountry: string | null;
    userAgent: string | null;
    createdAt: Date;
    lastActiveAt: Date;
    expiresAt: Date;
    revokedAt: Date | null;
    revokedReason: RevokedReason | null;
    authMethod: AuthMethod | null;
    persistent: boolean;
    previousRefreshHash: string | null;
    rotatedAt: Date | null;
}
