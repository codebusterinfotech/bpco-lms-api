export type RoleName = 'tenant_admin' | 'manager' | 'instructor' | 'learner';
export declare class UserRole {
    id: string;
    userId: string;
    role: RoleName;
    assignedBy: string | null;
    assignedAt: Date;
}
