// src/modules/users/users.service.ts
import { getContext } from '../../common/context/async-context';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { IdentityService } from '../../database/identity/identity.service';
import { Tenant } from '../../entities/public/tenant.entity';
import { User } from '../../entities/tenant/user.entity';
import { UserRole } from '../../entities/tenant/user-role.entity';
import { Department } from '../../entities/tenant/department.entity';

/** Module 2 learner-ui-packet §1 shape (nested user object). */
export interface MeUser {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  employeeId: string | null;
  designation: string | null;
  department: { id: string; name: string } | null;
  roles: string[];
  status: 'active' | 'locked';
  avatarUrl: string | null;
  createdAt: string;
}

export interface MeResponse {
  // Nested user object (Module 2 learner-ui contract).
  user: MeUser;
  // Flat fields retained for the admin app's existing MeResponse contract.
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
  /** Workspace requires 2FA for admins and this admin has not enrolled (DEC-24). */
  twoFactorSetupRequired: boolean;
  unreadNotificationCount: number;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
    private readonly identities: IdentityService,
  ) {}

  async me(userId: string, tenantId: string): Promise<MeResponse> {
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: userId } }),
    );
    if (!user) {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Authentication required.',
      });
    }

    const roleRows = await this.tenantDb.withRepo(UserRole, (repo) =>
      repo.find({ where: { userId } }),
    );
    const roles = roleRows.map((r) => r.role);

    let departmentName: string | null = null;
    if (user.departmentId) {
      const dept = await this.tenantDb.withRepo(Department, (repo) =>
        repo.findOne({ where: { id: user.departmentId! } }),
      );
      departmentName = dept?.name ?? null;
    }

    let managerName: string | null = null;
    if (user.managerId) {
      const mgr = await this.tenantDb.withRepo(User, (repo) =>
        repo.findOne({ where: { id: user.managerId! } }),
      );
      managerName = mgr?.name ?? null;
    }

    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });

    const department = user.departmentId
      ? { id: user.departmentId, name: departmentName ?? '' }
      : null;
    const meStatus: 'active' | 'locked' = user.status === 'locked' ? 'locked' : 'active';

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        employeeId: user.employeeId,
        designation: user.designation,
        department,
        roles,
        status: meStatus,
        avatarUrl: user.avatarUrl,
        createdAt: new Date(user.createdAt).toISOString(),
      },
      id: user.id,
      email: user.email,
      name: user.name,
      mobile: user.mobile,
      avatarUrl: user.avatarUrl,
      designation: user.designation,
      employeeId: user.employeeId,
      joiningDate: user.joiningDate,
      departmentId: user.departmentId,
      departmentName,
      managerId: user.managerId,
      managerName,
      roles,
      tenantId,
      tenant: {
        id: tenant?.id ?? tenantId,
        name: tenant?.name ?? '',
        subdomain: tenant?.subdomain ?? '',
        logoUrl: tenant?.logoUrl ?? null,
        primaryColor: tenant?.primaryColor ?? '#2563EB',
        kind: tenant?.kind ?? 'paid',
        status: tenant?.status ?? 'active',
      },
      permissions: this.permissionsFor(roles),
      /**
       * twoFactorSetupRequired: workspace requires 2FA for admins and this admin
       * has not enrolled (DEC-24). passwordChangeRequired: admin-set password
       * must be changed first (BP-1.3).
       */
      ...(await this.identities.signInRequirements(user.id, roles, getContext().authMethod)),
      // Notifications module (Module 10) not built yet → 0 for now.
      unreadNotificationCount: 0,
    };
  }

  private permissionsFor(roles: string[]) {
    const isAdmin = roles.some((r) => ['tenant_admin', 'super_admin'].includes(r));
    return {
      canManageUsers: isAdmin,
      canManageCourses: isAdmin || roles.includes('instructor'),
      canManageBilling: isAdmin,
      canViewReports: isAdmin || roles.includes('manager'),
    };
  }
}
