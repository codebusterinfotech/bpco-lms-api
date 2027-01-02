import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { IdentityService } from '../../database/identity/identity.service';
import { Tenant } from '../../entities/public/tenant.entity';
export interface MeUser {
    id: string;
    name: string;
    email: string;
    mobile: string | null;
    employeeId: string | null;
    designation: string | null;
    department: {
        id: string;
        name: string;
    } | null;
    roles: string[];
    status: 'active' | 'locked';
    avatarUrl: string | null;
    createdAt: string;
}
export interface MeResponse {
    user: MeUser;
    id: string;
    email: string;
    name: string;
    mobile: string | null;
    avatarUrl: string | null;
    designation: string | null;
    employeeId: string | null;
    joiningDate: string | null;
    departmentId: string | null;
    departmentName: string | null;
    managerId: string | null;
    managerName: string | null;
    roles: string[];
    tenantId: string;
    tenant: {
        id: string;
        name: string;
        subdomain: string;
        logoUrl: string | null;
        primaryColor: string;
        kind: string;
        status: string;
    };
    permissions: {
        canManageUsers: boolean;
        canManageCourses: boolean;
        canManageBilling: boolean;
        canViewReports: boolean;
    };
    twoFactorSetupRequired: boolean;
    unreadNotificationCount: number;
}
export declare class UsersService {
    private readonly tenantDb;
    private readonly tenantRepo;
    private readonly identities;
    constructor(tenantDb: TenantDataSourceService, tenantRepo: Repository<Tenant>, identities: IdentityService);
    me(userId: string, tenantId: string): Promise<MeResponse>;
    private permissionsFor;
}
