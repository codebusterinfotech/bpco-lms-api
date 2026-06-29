// src/modules/org/user-mapper.ts
import { EntityManager } from 'typeorm';
import { AssignableRole } from './dto/users.dto';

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
  manager: { id: string; name: string } | null;
  isDepartmentHead: boolean;
  invitedAt: string | null;
  inviteAcceptedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  status: UserDto['status'];
  roles: string[] | null;
  department_id: string | null;
  dept_name: string | null;
  designation: string | null;
  employee_id: string | null;
  mobile: string | null;
  manager_id: string | null;
  mgr_name: string | null;
  is_head: boolean;
  invited_at: Date | null;
  invite_accepted_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const SELECT = `
  SELECT u.id, u.email, u.name, u.status, u.department_id, u.designation,
         u.employee_id, u.mobile, u.manager_id, u.invite_accepted_at, u.last_login_at, u.created_at, u.updated_at,
         d.name AS dept_name,
         mgr.name AS mgr_name,
         (SELECT array_agg(role) FROM user_roles ur WHERE ur.user_id = u.id) AS roles,
         EXISTS(SELECT 1 FROM departments dh WHERE dh.department_head_id = u.id) AS is_head,
         (SELECT max(created_at) FROM invite_tokens it WHERE it.user_id = u.id) AS invited_at
  FROM users u
  LEFT JOIN departments d ON d.id = u.department_id
  LEFT JOIN users mgr ON mgr.id = u.manager_id`;

function rowToDto(r: UserRow): UserDto {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    status: r.status,
    roles: (r.roles ?? []).filter((x) =>
      ['tenant_admin', 'instructor', 'learner'].includes(x),
    ) as AssignableRole[],
    department: r.department_id
      ? { id: r.department_id, name: r.dept_name ?? '' }
      : null,
    designation: r.designation,
    employeeId: r.employee_id,
    mobile: r.mobile,
    manager: r.manager_id ? { id: r.manager_id, name: r.mgr_name ?? '' } : null,
    isDepartmentHead: r.is_head,
    invitedAt:
      r.status === 'pending_invite' && r.invited_at
        ? r.invited_at.toISOString()
        : null,
    inviteAcceptedAt: r.invite_accepted_at
      ? r.invite_accepted_at.toISOString()
      : null,
    lastLoginAt: r.last_login_at ? r.last_login_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/** Build a single UserDto by id, within a tenant-scoped manager. Null if absent. */
export async function buildUserDto(
  m: EntityManager,
  userId: string,
): Promise<UserDto | null> {
  const rows: UserRow[] = await m.query(`${SELECT} WHERE u.id = $1`, [userId]);
  return rows[0] ? rowToDto(rows[0]) : null;
}

export { SELECT as USER_SELECT, rowToDto as userRowToDto };
export type { UserRow };
