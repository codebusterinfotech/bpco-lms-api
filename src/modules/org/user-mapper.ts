// src/modules/org/user-mapper.ts
import { EntityManager } from 'typeorm';
import { AssignableRole, Gender } from './dto/users.dto';
import { User } from '../../entities/tenant/user.entity';
import { Department } from '../../entities/tenant/department.entity';
import { UserRole } from '../../entities/tenant/user-role.entity';
import { InviteToken } from '../../entities/tenant/invite-token.entity';

export interface UserDto {
  id: string;
  email: string;
  name: string;
  status: 'active' | 'locked' | 'deactivated' | 'pending_invite';
  roles: AssignableRole[];
  department: { id: string; name: string } | null;
  designation: string | null;
  employeeId: string | null;
  mobile: string | null;
  gender: Gender | null;
  manager: { id: string; name: string } | null;
  isDepartmentHead: boolean;
  /** LF48: the departments this person heads (Edit user shows "Head of …"). */
  headOfDepartments: Array<{ id: string; name: string }>;
  invitedAt: string | null;
  inviteAcceptedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const ASSIGNABLE_ROLES = ['tenant_admin', 'manager', 'instructor', 'learner'];

/** Build a single UserDto by id, within a tenant-scoped manager. Null if absent. */
export async function buildUserDto(
  m: EntityManager,
  userId: string,
): Promise<UserDto | null> {
  const user = await m.getRepository(User).findOne({ where: { id: userId } });
  if (!user) return null;

  const roles = (
    await m.getRepository(UserRole).find({ where: { userId }, select: { role: true } })
  )
    .map((r) => r.role as string)
    .filter((r) => ASSIGNABLE_ROLES.includes(r)) as AssignableRole[];

  const department = user.departmentId
    ? await m
        .getRepository(Department)
        .findOne({ where: { id: user.departmentId }, select: { id: true, name: true } })
    : null;

  const manager = user.managerId
    ? await m
        .getRepository(User)
        .findOne({ where: { id: user.managerId }, select: { id: true, name: true } })
    : null;

  const headOf = await m
    .getRepository(Department)
    .find({ where: { departmentHeadId: userId }, select: { id: true, name: true }, order: { name: 'ASC' } });
  const isDepartmentHead = headOf.length > 0;

  // invitedAt is only meaningful for a pending invite (latest token issued).
  let invitedAt: string | null = null;
  if (user.status === 'pending_invite') {
    const latest = await m.getRepository(InviteToken).findOne({
      where: { userId },
      order: { createdAt: 'DESC' },
      select: { createdAt: true },
    });
    invitedAt = latest ? latest.createdAt.toISOString() : null;
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    status: user.status,
    roles,
    department: department ? { id: department.id, name: department.name } : null,
    designation: user.designation,
    employeeId: user.employeeId,
    mobile: user.mobile,
    gender: user.gender,
    manager: manager ? { id: manager.id, name: manager.name } : null,
    isDepartmentHead,
    headOfDepartments: headOf.map((d) => ({ id: d.id, name: d.name })),
    invitedAt,
    inviteAcceptedAt: user.inviteAcceptedAt ? user.inviteAcceptedAt.toISOString() : null,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
