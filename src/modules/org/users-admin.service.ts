// src/modules/org/users-admin.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, IsNull } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { User } from '../../entities/tenant/user.entity';
import { AuditService } from '../../common/services/audit.service';
import { TokenService } from '../auth/token.service';
import { PasswordService } from '../auth/password.service';
import { CreateUserDto, UpdateUserDto, AssignableRole } from './dto/users.dto';
import { buildUserDto, UserDto } from './user-mapper';

const INVITE_TTL_DAYS = 7;

export interface UserDetailDto extends UserDto {
  lastLoginAt: string | null;
  lastLoginCountry: string | null;
  invitedBy: { id: string; name: string } | null;
  joiningDate: string | null;
  inviteExpired: boolean;
  inviteResentCount: number;
}

@Injectable()
export class UsersAdminService {
  private readonly logger = new Logger(UsersAdminService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
  ) {}

  // ---- POST /users ----------------------------------------------------------
  async create(dto: CreateUserDto): Promise<UserDto> {
    const ctx = getContext();
    const adminId = ctx.userId!;
    const email = dto.email.toLowerCase();

    const { userId, rawToken } = await this.tenantDb.runInTenant(async (m) => {
      await this.assertEmailFree(m, email);

      if (dto.departmentId) {
        const dept = await m.query(`SELECT department_head_id FROM departments WHERE id = $1`, [dto.departmentId]);
        if (dept.length === 0) {
          throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
        }
        if (dto.setAsDepartmentHead && dept[0].department_head_id) {
          throw new BadRequestException({
            code: 'DEPARTMENT_HEAD_INVALID',
            message: 'Department already has a head. Change requires Phase 1.5.',
          });
        }
      } else if (dto.setAsDepartmentHead) {
        throw new BadRequestException({
          code: 'DEPARTMENT_HEAD_INVALID',
          message: 'Cannot set as department head without a department.',
        });
      }

      // 1. users row
      const rows = await m.query(
        `INSERT INTO users (email, name, status, designation, employee_id, mobile, department_id, manager_id, invited_by)
         VALUES ($1,$2,'pending_invite',$3,$4,$5,$6,$7,$8) RETURNING id`,
        [email, dto.name, dto.designation ?? null, dto.employeeId ?? null, dto.mobile ?? null, dto.departmentId ?? null, dto.managerId ?? null, adminId],
      );
      const newId: string = rows[0].id;

      // 2. roles (+ implicit learner)
      const roles = new Set<AssignableRole>(dto.roles);
      roles.add('learner');
      for (const role of roles) {
        await m.query(
          `INSERT INTO user_roles (user_id, role, assigned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [newId, role, adminId],
        );
      }

      // 3. directory mirror
      await m.query(
        `INSERT INTO public.user_directory (email, tenant_id, tenant_user_id, status)
         VALUES ($1,$2,$3,'pending_invite')`,
        [email, ctx.tenantId, newId],
      );

      // 4. department count / head
      if (dto.departmentId) {
        await m.query(`UPDATE departments SET user_count = user_count + 1 WHERE id = $1`, [dto.departmentId]);
        if (dto.setAsDepartmentHead) {
          await m.query(`UPDATE departments SET department_head_id = $1 WHERE id = $2 AND department_head_id IS NULL`, [newId, dto.departmentId]);
        }
      }

      // 5. invite token
      const rawToken = await this.issueInviteToken(m, newId, adminId);

      // 6. audit
      await this.audit.logWith(m, {
        action: 'user.invited',
        category: 'user',
        entityType: 'user',
        entityId: newId,
        entityLabel: dto.name,
        details: { roles: [...roles], departmentId: dto.departmentId ?? null },
      });

      return { userId: newId, rawToken };
    });

    // 7. email stub (after commit)
    this.logInvite(email, rawToken);

    return this.fetch(userId);
  }

  // ---- GET /users -----------------------------------------------------------
  async list(query: {
    page?: number;
    pageSize?: number;
    sort?: string;
    q?: string;
    status?: string;
    role?: string;
    departmentId?: string;
  }): Promise<{
    items: (UserDto & { inviteExpired?: boolean })[];
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  }> {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25));
    const order = this.parseSort(query.sort);

    return this.tenantDb.runInTenant(async (m) => {
      const params: unknown[] = [];
      const conds: string[] = ['u.deleted_at IS NULL'];

      if (query.status) {
        const statuses = query.status.split(',').map((s) => s.trim());
        params.push(statuses);
        conds.push(`u.status = ANY($${params.length})`);
      } else {
        conds.push(`u.status IN ('active','locked','pending_invite')`);
      }
      if (query.role) {
        params.push(query.role);
        conds.push(`EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = $${params.length})`);
      }
      if (query.departmentId) {
        params.push(query.departmentId);
        conds.push(`u.department_id = $${params.length}`);
      }
      if (query.q?.trim()) {
        params.push(`%${query.q.trim()}%`);
        conds.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.designation ILIKE $${params.length} OR u.employee_id ILIKE $${params.length})`);
      }
      const where = `WHERE ${conds.join(' AND ')}`;

      const countRows = await m.query(`SELECT COUNT(*)::int AS n FROM users u ${where}`, params);
      const totalItems: number = countRows[0].n;

      params.push(pageSize, (page - 1) * pageSize);
      const rows = await m.query(
        `SELECT u.id,
                (SELECT max(expires_at) FROM invite_tokens it WHERE it.user_id = u.id AND it.used_at IS NULL AND it.invalidated_at IS NULL) AS invite_expires
         FROM users u ${where} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );

      const items: (UserDto & { inviteExpired?: boolean })[] = [];
      for (const r of rows as { id: string; invite_expires: Date | null }[]) {
        const dto = await buildUserDto(m, r.id);
        if (!dto) continue;
        if (dto.status === 'pending_invite') {
          (dto as UserDto & { inviteExpired?: boolean }).inviteExpired =
            !r.invite_expires || r.invite_expires.getTime() < Date.now();
        }
        items.push(dto);
      }
      return {
        items,
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      };
    });
  }

  // ---- GET /users/{id} ------------------------------------------------------
  async getDetail(id: string): Promise<UserDetailDto> {
    return this.tenantDb.runInTenant(async (m) => {
      const base = await buildUserDto(m, id);
      if (!base) throw this.userNotFound();
      const rows = await m.query(
        `SELECT u.last_login_at, u.last_login_country, u.joining_date,
                ib.id AS ib_id, ib.name AS ib_name,
                (SELECT count(*)::int FROM invite_tokens it WHERE it.user_id = u.id) AS resent,
                (SELECT max(expires_at) FROM invite_tokens it WHERE it.user_id = u.id AND it.used_at IS NULL AND it.invalidated_at IS NULL) AS invite_expires
         FROM users u LEFT JOIN users ib ON ib.id = u.invited_by WHERE u.id = $1`,
        [id],
      );
      const r = rows[0];
      return {
        ...base,
        lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
        lastLoginCountry: r.last_login_country,
        invitedBy: r.ib_id ? { id: r.ib_id, name: r.ib_name ?? '' } : null,
        joiningDate: r.joining_date ?? null,
        inviteExpired: base.status === 'pending_invite' ? !r.invite_expires || new Date(r.invite_expires).getTime() < Date.now() : false,
        inviteResentCount: Number(r.resent),
      };
    });
  }

  // ---- PATCH /users/{id} ----------------------------------------------------
  async update(id: string, dto: UpdateUserDto): Promise<UserDto> {
    const ctx = getContext();
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(User);
      const user = await repo.findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();

      const changed: string[] = [];

      // email change
      if (dto.email && dto.email.toLowerCase() !== user.email) {
        const newEmail = dto.email.toLowerCase();
        await this.assertEmailFree(m, newEmail);
        await repo.update(id, { email: newEmail });
        await m.query(`UPDATE public.user_directory SET email = $1 WHERE tenant_user_id = $2`, [newEmail, id]);
        await m.query(
          `UPDATE sessions SET revoked_at = now(), revoked_reason = 'email_changed' WHERE user_id = $1 AND revoked_at IS NULL`,
          [id],
        );
        await this.audit.logWith(m, {
          action: 'user.email_changed',
          category: 'user',
          entityType: 'user',
          entityId: id,
          entityLabel: dto.name ?? user.name,
          details: { oldEmail: user.email, newEmail },
        });
      }

      // roles diff
      if (dto.roles) {
        const current: string[] = (
          await m.query(`SELECT role FROM user_roles WHERE user_id = $1`, [id])
        ).map((x: { role: string }) => x.role);
        const next = new Set<string>(dto.roles);
        next.add('learner'); // implicit learner invariant
        const additions = [...next].filter((r) => !current.includes(r));
        const removals = current.filter((r) => !next.has(r) && r !== 'learner');

        if (removals.includes('tenant_admin')) {
          await this.assertNotLastAdmin(m, id);
        }
        for (const role of additions) {
          await m.query(
            `INSERT INTO user_roles (user_id, role, assigned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [id, role, ctx.userId],
          );
          await this.audit.logWith(m, { action: 'user.role_assigned', category: 'user', entityType: 'user', entityId: id, details: { role } });
        }
        for (const role of removals) {
          await m.query(`DELETE FROM user_roles WHERE user_id = $1 AND role = $2`, [id, role]);
          await this.audit.logWith(m, { action: 'user.role_removed', category: 'user', entityType: 'user', entityId: id, details: { role } });
        }
      }

      // department change
      if (dto.departmentId !== undefined && dto.departmentId !== user.departmentId) {
        if (dto.departmentId) {
          const exists = await m.query(`SELECT 1 FROM departments WHERE id = $1`, [dto.departmentId]);
          if (exists.length === 0) throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
        }
        const isActive = user.status === 'active' || user.status === 'locked';
        if (isActive && user.departmentId) await m.query(`UPDATE departments SET user_count = GREATEST(user_count - 1, 0) WHERE id = $1`, [user.departmentId]);
        if (isActive && dto.departmentId) await m.query(`UPDATE departments SET user_count = user_count + 1 WHERE id = $1`, [dto.departmentId]);
        await repo.update(id, { departmentId: dto.departmentId });
        changed.push('department');
      }

      // simple fields
      const patch: Partial<User> = {};
      if (dto.name !== undefined && dto.name !== user.name) { patch.name = dto.name; changed.push('name'); }
      if (dto.designation !== undefined) { patch.designation = dto.designation; changed.push('designation'); }
      if (dto.employeeId !== undefined) { patch.employeeId = dto.employeeId; changed.push('employeeId'); }
      if (dto.mobile !== undefined) { patch.mobile = dto.mobile; changed.push('mobile'); }
      if (Object.keys(patch).length > 0) await repo.update(id, patch);

      if (changed.length > 0) {
        await this.audit.logWith(m, {
          action: 'user.profile_updated_admin',
          category: 'user',
          entityType: 'user',
          entityId: id,
          details: { changedFields: changed },
        });
      }
    });
    return this.fetch(id);
  }

  // ---- POST /users/{id}/resend-invite --------------------------------------
  async resendInvite(id: string): Promise<{ invitedAt: string; expiresAt: string }> {
    const adminId = getContext().userId!;
    const out = await this.tenantDb.runInTenant(async (m) => {
      const user = await m.getRepository(User).findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();
      if (user.status !== 'pending_invite') {
        throw new ConflictException({ code: 'USER_ALREADY_ACTIVE', message: 'This user is already active.' });
      }
      await m.query(
        `UPDATE invite_tokens SET invalidated_at = now() WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
        [id],
      );
      const raw = await this.issueInviteToken(m, id, adminId);
      const row = await m.query(`SELECT created_at, expires_at FROM invite_tokens WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [id]);
      await this.audit.logWith(m, { action: 'user.invite_resent', category: 'user', entityType: 'user', entityId: id });
      this.logInvite(user.email, raw);
      return { invitedAt: new Date(row[0].created_at).toISOString(), expiresAt: new Date(row[0].expires_at).toISOString() };
    });
    return out;
  }

  // ---- POST /users/{id}/deactivate -----------------------------------------
  async deactivate(id: string): Promise<UserDto> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(User);
      const user = await repo.findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();
      if (user.status === 'deactivated') return; // idempotent

      const isAdmin = (
        await m.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'tenant_admin'`, [id])
      ).length > 0;
      if (isAdmin) await this.assertNotLastAdmin(m, id);

      await repo.update(id, { status: 'deactivated' });
      await m.query(`UPDATE public.user_directory SET status = 'deactivated' WHERE tenant_user_id = $1`, [id]);
      await m.query(`UPDATE sessions SET revoked_at = now(), revoked_reason = 'user_deactivated' WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
      await m.query(`UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()`, [id]);
      await m.query(`UPDATE invite_tokens SET invalidated_at = now() WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`, [id]);

      if ((user.status === 'active' || user.status === 'locked') && user.departmentId) {
        await m.query(`UPDATE departments SET user_count = GREATEST(user_count - 1, 0) WHERE id = $1`, [user.departmentId]);
      }
      // clear department head if this user was one
      await m.query(`UPDATE departments SET department_head_id = NULL WHERE department_head_id = $1`, [id]);

      // cohort cleanup + recount affected
      const affected = await m.query(`DELETE FROM cohort_members WHERE user_id = $1 RETURNING cohort_id`, [id]);
      const cohortIds = [...new Set((affected as { cohort_id: string }[]).map((r) => r.cohort_id))];
      for (const cId of cohortIds) {
        await m.query(`UPDATE cohorts SET member_count = (SELECT COUNT(*) FROM cohort_members WHERE cohort_id = $1) WHERE id = $1`, [cId]);
      }

      await this.audit.logWith(m, {
        action: 'user.deactivated',
        category: 'user',
        entityType: 'user',
        entityId: id,
        entityLabel: user.name,
      });
    });
    return this.fetch(id);
  }

  // ---- POST /users/{id}/reactivate -----------------------------------------
  async reactivate(id: string): Promise<UserDto> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(User);
      const user = await repo.findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();
      if (user.status !== 'deactivated') {
        throw new ConflictException({ code: 'USER_NOT_DEACTIVATED', message: 'This user is not deactivated.' });
      }
      await repo.update(id, { status: 'active' });
      await m.query(`UPDATE public.user_directory SET status = 'active' WHERE tenant_user_id = $1`, [id]);
      if (user.departmentId) await m.query(`UPDATE departments SET user_count = user_count + 1 WHERE id = $1`, [user.departmentId]);
      await this.audit.logWith(m, { action: 'user.reactivated', category: 'user', entityType: 'user', entityId: id, entityLabel: user.name });
    });
    return this.fetch(id);
  }

  // ---- helpers --------------------------------------------------------------
  private fetch(id: string): Promise<UserDto> {
    return this.tenantDb.runInTenant(async (m) => {
      const dto = await buildUserDto(m, id);
      if (!dto) throw this.userNotFound();
      return dto;
    });
  }

  private async issueInviteToken(m: EntityManager, userId: string, adminId: string): Promise<string> {
    const raw = this.tokens.newRefreshToken();
    const lookup = this.tokens.hashToken(raw);
    const bcryptHash = await this.passwords.hash(raw);
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
    await m.query(
      `INSERT INTO invite_tokens (user_id, token_hash, token_lookup_hash, expires_at, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [userId, bcryptHash, lookup, expiresAt, adminId],
    );
    return raw;
  }

  private logInvite(email: string, rawToken: string): void {
    const ctx = getContext();
    const link = `https://${ctx.subdomain}.elevityhub.com/accept-invite?token=${rawToken}`;
    this.logger.log(`[email stub] Invite for ${email}: ${link}`);
  }

  private async assertEmailFree(m: EntityManager, email: string): Promise<void> {
    const rows = await m.query(`SELECT id, status FROM users WHERE email = $1 AND deleted_at IS NULL LIMIT 1`, [email]);
    if (rows.length === 0) return;
    const { id, status } = rows[0] as { id: string; status: string };
    if (status === 'deactivated') {
      throw new ConflictException({ code: 'USER_EMAIL_TAKEN_DEACTIVATED', message: 'This email belongs to a deactivated user.', details: { deactivatedUserId: id } });
    }
    if (status === 'pending_invite') {
      throw new ConflictException({ code: 'USER_EMAIL_TAKEN_PENDING', message: 'An invite is already pending for this email.', details: { existingUserId: id } });
    }
    throw new ConflictException({ code: 'USER_EMAIL_TAKEN_ACTIVE', message: 'A user with this email already exists.', details: { existingUserId: id } });
  }

  private async assertNotLastAdmin(m: EntityManager, excludeUserId: string): Promise<void> {
    const rows = await m.query(
      `SELECT COUNT(*)::int AS n FROM user_roles ur
       JOIN users u ON u.id = ur.user_id
       WHERE ur.role = 'tenant_admin' AND u.status IN ('active','locked') AND ur.user_id <> $1`,
      [excludeUserId],
    );
    if (rows[0].n === 0) {
      throw new ConflictException({
        code: 'LAST_TENANT_ADMIN_GUARD',
        message: 'You cannot remove the last Tenant Admin. Promote another user first.',
      });
    }
  }

  private parseSort(sort?: string): string {
    const [f, d] = (sort ?? 'name:asc').split(':');
    const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const map: Record<string, string> = {
      name: 'u.name', email: 'u.email', createdAt: 'u.created_at', lastLoginAt: 'u.last_login_at', status: 'u.status',
    };
    return `${map[f] ?? 'u.name'} ${dir}`;
  }

  private userNotFound() {
    return new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
  }
}
