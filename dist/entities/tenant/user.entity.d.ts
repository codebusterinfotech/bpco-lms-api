export type UserStatus = 'active' | 'locked' | 'deactivated' | 'pending_invite';
export declare class User {
    id: string;
    email: string;
    emailHash: string;
    identityId: string | null;
    name: string;
    designation: string | null;
    employeeId: string | null;
    mobile: string | null;
    gender: 'male' | 'female' | null;
    joiningDate: string | null;
    avatarUrl: string | null;
    departmentId: string | null;
    managerId: string | null;
    status: UserStatus;
    lastLoginAt: Date | null;
    lastLoginCountry: string | null;
    expiresAt: Date | null;
    invitedBy: string | null;
    inviteAcceptedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}
