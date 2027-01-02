export type DirectoryStatus = 'active' | 'locked' | 'deactivated' | 'pending_invite';
export declare class UserDirectory {
    id: string;
    email: string;
    emailHash: string;
    identityId: string | null;
    tenantId: string;
    tenantUserId: string;
    status: DirectoryStatus;
    createdAt: Date;
    updatedAt: Date;
}
