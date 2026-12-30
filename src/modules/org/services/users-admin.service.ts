// src/modules/org/services/users-admin.service.ts
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, In, IsNull, MoreThan } from 'typeorm';
import { ctxTenantId, getContext } from '../../../common/context/async-context';
import { tenantUrl } from '../../../common/tenant-url';
import { MailService } from '../../../common/services/mail.service';
import { accountReadyMail, inviteMail, passwordSetByAdminMail } from '../../../common/services/mail-templates';
import { Identity } from '../../../entities/public/identity.entity';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { UserRole } from '../../../entities/tenant/user-role.entity';
import { Department } from '../../../entities/tenant/department.entity';
import { InviteToken } from '../../../entities/tenant/invite-token.entity';
import { Session } from '../../../entities/tenant/session.entity';
import { PasswordResetToken } from '../../../entities/tenant/password-reset-token.entity';
import { CohortMember } from '../../../entities/tenant/cohort-member.entity';
import { Cohort } from '../../../entities/tenant/cohort.entity';
import { UserDirectory } from '../../../entities/public/user-directory.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { TwoFactorService } from '../../auth/services/two-factor.service';
import { UserDesignationsService } from './user-designations.service';
import { AuditService } from '../../../common/services/audit.service';
import { TokenService } from '../../auth/services/token.service';
import { PasswordService } from '../../auth/services/password.service';
import { CreateUserDto, Gender, UpdateUserDto, AssignableRole, SetUserPasswordDto } from '../dto/users.dto';
import { buildUserDto, UserDto } from '../user-mapper';
import { randomUUID } from 'crypto';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { AdminEnrolmentsService } from '../../enrolments/admin-enrolments.service';
import { emailHash, maskEmail } from '../../../common/crypto/email-crypto';
import { PasswordResetService } from '../../auth/services/password-reset.service';
import { AudienceSyncService } from '../../enrolments/audience-sync.service';

const INVITE_TTL_DAYS = 7;

/** A search term this shape is treated as a full address and matched by hash. */
const LOOKS_LIKE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Per-process idempotency cache for bulk actions (24h). Redis is the multi-instance path.
const BULK_IDEMPOTENCY = new Map<string, { at: number; body: unknown }>();

const SORT_MAP: Record<string, string> = {
  name: 'u.name',
  // Email is stored encrypted, so ordering by it would order ciphertext.
  // sort=email falls back to name, which is the useful ordering anyway.
  email: 'u.name',
  createdAt: 'u.createdAt',
  lastLoginAt: 'u.lastLoginAt',
  status: 'u.status',
};

export interface UserDetailDto extends UserDto {
  lastLoginAt: string | null;
  lastLoginCountry: string | null;
  invitedBy: { id: string; name: string } | null;
  joiningDate: string | null;
  inviteExpired: boolean;
  inviteResentCount: number;
  /** 2FA state of the person's login, and whether THIS workspace's admin may turn it off (DEC-24). */
  twoFactor: { enabled: boolean; adminCanDisable: boolean };
}

@Injectable()
export class UsersAdminService {
  private readonly logger = new Logger(UsersAdminService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly enrolments: AdminEnrolmentsService,
    private readonly passwordReset: PasswordResetService,
    private readonly mail: MailService,
    private readonly identities: IdentityService,
    private readonly twoFactorService: TwoFactorService,
    private readonly limits: WorkspaceLimitsService,
    private readonly userDesignations: UserDesignationsService,
    private readonly audience: AudienceSyncService,
  ) {}

  // ---- POST /users/bulk-action (M5 §2) --------------------------------------

  async bulkAction(
    body: { user_ids?: string[]; action?: string; params?: Record<string, unknown> },
    actor: AccessTokenPayload,
    idempotencyKey: string,
  ): Promise<unknown> {
    const cacheKey = `${actor.tenant_id}:${idempotencyKey}`;
    const cached = BULK_IDEMPOTENCY.get(cacheKey);
    if (cached && Date.now() - cached.at < 24 * 3600 * 1000) return cached.body;

    const userIds = body.user_ids ?? [];
    const action = body.action ?? '';
    const params = body.params ?? {};
    if (!['transfer_department', 'change_manager', 'activate', 'deactivate', 'enrol'].includes(action)) {
      throw new BadRequestException({ code: 'invalid_bulk_action', message: 'Unsupported bulk action.' });
    }
    if (userIds.length === 0) throw new BadRequestException({ code: 'validation_error', message: 'No user_ids supplied.' });
    if (userIds.length > 500) throw new BadRequestException({ code: 'bulk_size_exceeded', message: 'Maximum 500 users per bulk action.' });

    // enrol delegates to the M4 enrolment engine (duplicate handling, intents, notifications).
    if (action === 'enrol') {
      const res = await this.enrolments.assign(
        {
          course_id: params.course_id as string,
          targets: { user_ids: userIds },
          // OP194 (user 2026-12-05): no due date sent = the course's Default due date (none if unset).
          due_date_mode: (params.due_date_mode as never) ?? 'course_default',
          due_date_value: params.due_date_value,
          // OP159 (user 1a): "already enrolled are skipped" means left as they are, due date too.
          leave_enrolled_as_is: true,
        } as never,
        actor,
        idempotencyKey,
      );
      const s = (res as { summary: { created: number; updated_due_date: number; skipped_duplicate: number; skipped_ended: number; skipped_deactivated_user: number } }).summary;
      const result = {
        requested: userIds.length,
        succeeded: s.created + s.updated_due_date,
        skipped: s.skipped_duplicate + s.skipped_ended + s.skipped_deactivated_user,
        failed: 0,
        skipped_details: [] as Array<{ user_id: string; reason: string }>,
        failed_details: [] as Array<{ user_id: string; reason: string }>,
        audit_batch_id: null as string | null,
        notification_id: null as string | null,
      };
      BULK_IDEMPOTENCY.set(cacheKey, { at: Date.now(), body: result });
      return result;
    }

    const result = await this.tenantDb.runInTenant(async (m) => {
      const batchId = randomUUID();
      const userRepo = m.getRepository(User);
      const users = await userRepo.find({ where: { id: In(userIds) } });
      const byId = new Map(users.map((u) => [u.id, u]));

      // change_manager: all target managers must hold the manager role (pre-check).
      if (action === 'change_manager') {
        await this.assertManagerRole(m, params.manager_id as string);
      }

      const skipped: Array<{ user_id: string; reason: string }> = [];
      const failed: Array<{ user_id: string; reason: string }> = [];
      let succeeded = 0;

      for (const id of userIds) {
        const u = byId.get(id);
        if (!u) { failed.push({ user_id: id, reason: 'not_found' }); continue; }
        try {
          if (action === 'transfer_department') {
            const dept = params.department_id as string;
            if (u.status === 'deactivated') { skipped.push({ user_id: id, reason: 'user_deactivated' }); continue; }
            if (u.departmentId === dept) { skipped.push({ user_id: id, reason: 'already_in_target_department' }); continue; }
            await userRepo.update({ id }, { departmentId: dept });
            succeeded++;
          } else if (action === 'change_manager') {
            const mgr = params.manager_id as string;
            if (id === mgr) { skipped.push({ user_id: id, reason: 'self_assignment' }); continue; }
            if (u.managerId === mgr) { skipped.push({ user_id: id, reason: 'already_reporting_to_manager' }); continue; }
            await userRepo.update({ id }, { managerId: mgr });
            succeeded++;
          } else if (action === 'activate') {
            // The same steps as the single Reactivate (SEC45). An invited person becomes
            // active only by accepting their invite, never through this.
            if (u.status === 'active') { skipped.push({ user_id: id, reason: 'already_active' }); continue; }
            if (u.status !== 'deactivated') { skipped.push({ user_id: id, reason: 'not_deactivated' }); continue; }
            // BP-1.8: a deactivated person takes a place again.
            if (!(await this.limits.roomForUsers(1, m))) {
              skipped.push({ user_id: id, reason: 'user_limit_reached' });
              continue;
            }
            await this.reactivateIn(m, u);
            succeeded++;
          } else if (action === 'deactivate') {
            // The same steps as the single Deactivate (SEC45).
            if (u.status === 'deactivated') { skipped.push({ user_id: id, reason: 'already_deactivated' }); continue; }
            if (await this.isLastAdmin(m, id)) { skipped.push({ user_id: id, reason: 'last_tenant_admin' }); continue; }
            await this.deactivateIn(m, u);
            succeeded++;
          }
        } catch {
          failed.push({ user_id: id, reason: 'internal_error' });
        }
      }

      await this.audit.logWith(m, {
        action: `user.bulk_${action}`,
        category: 'user',
        entityType: 'user',
        entityId: batchId,
        entityLabel: `${succeeded} users`,
        details: { audit_batch_id: batchId, action, requested: userIds.length, succeeded, skipped: skipped.length, params },
      });

      return {
        requested: userIds.length, succeeded, skipped: skipped.length, failed: failed.length,
        skipped_details: skipped, failed_details: failed, audit_batch_id: batchId, notification_id: null,
      };
    });

    if (action === 'deactivate' || action === 'activate') await this.limits.checkWarning('users'); // BP-1.8
    BULK_IDEMPOTENCY.set(cacheKey, { at: Date.now(), body: result });
    return result;
  }

  // ---- POST /users ----------------------------------------------------------
  async create(dto: CreateUserDto): Promise<UserDto & { existingAccount: boolean; passwordSet: boolean }> {
    const ctx = getContext();
    const adminId = ctx.userId!;
    const email = dto.email.toLowerCase();
    const passwordHash = dto.password ? await this.passwords.hash(dto.password) : null;

    const added = await this.tenantDb.runInTenant(async (m) => {
      await this.assertEmailFree(m, email);
      await this.limits.assertRoomForUsers(1, m); // BP-1.8
      // LF48: the same check as the bulk "Change manager" (it was skipped here).
      if (dto.managerId) await this.assertManagerRole(m, dto.managerId);

      if (dto.departmentId) {
        const dept = await m
          .getRepository(Department)
          .findOne({ where: { id: dto.departmentId }, select: { id: true, departmentHeadId: true } });
        if (!dept) {
          throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
        }
        if (dto.setAsDepartmentHead && dept.departmentHeadId) {
          throw new BadRequestException({
            code: 'DEPARTMENT_HEAD_INVALID',
            message: 'This department already has a head. Change it on the Departments page.',
          });
        }
      } else if (dto.setAsDepartmentHead) {
        throw new BadRequestException({
          code: 'DEPARTMENT_HEAD_INVALID',
          message: 'Cannot set as department head without a department.',
        });
      }

      return this.insertMember(
        m,
        {
          email,
          name: dto.name,
          roles: dto.roles,
          departmentId: dto.departmentId ?? null,
          setAsDepartmentHead: !!dto.setAsDepartmentHead,
          designation: dto.designation ?? null,
          employeeId: dto.employeeId ?? null,
          mobile: dto.mobile ?? null,
          gender: dto.gender ?? null,
          managerId: dto.managerId ?? null,
          passwordHash,
          mustChangePassword: dto.mustChangePassword ?? true,
        },
        adminId,
        'manual',
      );
    });

    // invite / "account ready" email after commit (SMTP must not hold the transaction)
    await this.sendWelcome(added);
    await this.limits.checkWarning('users'); // 90% email (BP-1.8)

    return {
      ...(await this.fetch(added.userId)),
      existingAccount: added.existingAccount,
      passwordSet: added.passwordSet,
    };
  }

  /**
   * Adds one person to the current workspace inside the caller's transaction.
   * Shared by "add person" and the import sheet (BP-1.3). The caller has
   * already checked the email is free here and the department exists.
   *
   * Login (DEC-23): an email that already uses ElevityHub keeps its login and
   * accepts an invite with the existing password; an admin password is then
   * ignored (existingAccount). Otherwise a new login is made; with a password
   * the person is active at once (no invite), else they get an invite.
   */
  async insertMember(
    m: EntityManager,
    input: NewMemberInput,
    adminId: string,
    source: 'manual' | 'import',
  ): Promise<AddedMember> {
    const ctx = getContext();
    const { email } = input;

    // 1. the person's login
    const found = await this.identities.findOrCreate(m, email);
    const { created } = found;
    const clearedUnproven = !created && found.identity.emailUnproven;
    const identity = created ? found.identity : await this.identities.clearUnprovenLogin(m, found.identity);
    let passwordSet = false;
    if (input.passwordHash) {
      // A login with no password and no workspace (e.g. left every workspace
      // before ever setting one) is treated as new.
      const unused = created || (!identity.passwordHash && (await this.identities.memberships(identity.id)).length === 0);
      if (unused) {
        await m.getRepository(Identity).update(identity.id, {
          passwordHash: input.passwordHash,
          passwordChangedAt: new Date(),
          mustChangePassword: input.mustChangePassword,
          emailUnproven: true,
        });
        passwordSet = true;
      }
    }
    // A cleared login has no password left to use, so this person is invited like someone new.
    const existingAccount = !created && !passwordSet && !clearedUnproven;
    const status = passwordSet ? 'active' : 'pending_invite';

    // 2. users row (membership in this workspace)
    const userRepo = m.getRepository(User);
    const saved = await userRepo.save(
      userRepo.create({
        email,
        emailHash: emailHash(email),
        identityId: identity.id,
        name: input.name,
        status,
        designation: input.designation,
        employeeId: input.employeeId,
        mobile: input.mobile,
        gender: input.gender,
        departmentId: input.departmentId,
        managerId: input.managerId,
        invitedBy: adminId,
      }),
    );
    const newId = saved.id;

    // 3. roles (+ implicit learner)
    const roles = new Set<AssignableRole>(input.roles);
    roles.add('learner');
    await this.insertRoles(m, newId, [...roles], adminId);

    // 4. directory mirror
    const dirRepo = m.getRepository(UserDirectory);
    await dirRepo.save(
      dirRepo.create({
        email,
        emailHash: emailHash(email),
        identityId: identity.id,
        tenantId: ctx.tenantId!,
        tenantUserId: newId,
        status,
      }),
    );

    // 5. department head (the department's people are counted live, OP157)
    if (input.departmentId) {
      if (input.setAsDepartmentHead) {
        await m
          .getRepository(Department)
          .update({ id: input.departmentId, departmentHeadId: IsNull() }, { departmentHeadId: newId });
      }
    }

    // 6. invite token (not needed when the admin set a password)
    const rawToken = passwordSet ? null : await this.issueInviteToken(m, newId, adminId);

    // 7. audit (the password itself is never logged)
    await this.audit.logWith(m, {
      action: passwordSet ? 'user.created_with_password' : 'user.invited',
      category: 'user',
      entityType: 'user',
      entityId: newId,
      entityLabel: input.name,
      details: {
        roles: [...roles],
        departmentId: input.departmentId,
        source,
        ...(passwordSet ? { mustChangePassword: input.mustChangePassword } : {}),
        ...(existingAccount ? { existingAccount: true } : {}),
      },
    });

    return { userId: newId, email, rawToken, existingAccount, passwordSet };
  }

  /** After commit: invite email, or "account ready" when the admin set a password. */
  async sendWelcome(added: AddedMember): Promise<boolean> {
    if (added.rawToken) return this.sendInvite(added.email, added.rawToken);
    if (added.passwordSet) {
      const link = tenantUrl(getContext().subdomain!, '/login');
      return this.mail.send({ to: added.email, ...accountReadyMail(link) });
    }
    return false;
  }

  // ---- POST /users/{id}/set-password (BP-1.3) -------------------------------
  /**
   * The admin sets this person's password. Only while the person belongs to
   * this workspace alone (DEC-23); otherwise only the reset-link email is
   * offered. A pending invite becomes active and its link stops working.
   */
  async setPassword(
    id: string,
    dto: SetUserPasswordDto,
  ): Promise<{ passwordSet: true; mustChangePassword: boolean; activated: boolean }> {
    const adminId = getContext().userId!;
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id, deletedAt: IsNull() } }),
    );
    if (!user) throw this.userNotFound();
    if (user.status === 'deactivated') {
      throw new ConflictException({
        code: 'USER_DEACTIVATED',
        message: 'Reactivate this user before setting their password.',
      });
    }
    const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
    if (!identity) throw this.userNotFound();
    if ((await this.identities.memberships(identity.id)).length > 1) {
      throw new ConflictException({
        code: 'PASSWORD_SHARED_LOGIN',
        message:
          'This person uses the same login in other workspaces, so you cannot set their password. Send them a reset link instead.',
      });
    }

    const mustChange = dto.mustChangePassword ?? true;
    await this.identities.adminSetPassword(identity.id, await this.passwords.hash(dto.password), mustChange);

    const activated = user.status === 'pending_invite';
    await this.tenantDb.runInTenant(async (m) => {
      if (activated) {
        await m.getRepository(User).update(id, { status: 'active' });
        await m.getRepository(UserDirectory).update({ tenantId: ctxTenantId(), tenantUserId: id }, { status: 'active' });
        await m
          .getRepository(InviteToken)
          .update({ userId: id, usedAt: IsNull(), invalidatedAt: IsNull() }, { invalidatedAt: new Date() });
      }
      await this.audit.logWith(m, {
        action: 'user.password_set_by_admin',
        category: 'user',
        entityType: 'user',
        entityId: id,
        entityLabel: user.name,
        details: { mustChangePassword: mustChange, activated, by: adminId },
      });
    });

    // Tell the person (never the password): new account, or "changed by your admin".
    const link = tenantUrl(getContext().subdomain!, '/login');
    await this.mail.send({
      to: user.email,
      ...(activated ? accountReadyMail(link) : passwordSetByAdminMail(link)),
    });
    return { passwordSet: true, mustChangePassword: mustChange, activated };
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
    // M5 §1 extensions
    managerId?: string;
    enrolmentStatus?: string; // any | active | completed | overdue | not_enrolled_in_any
    enrolledInCourseId?: string;
    progressMin?: number;
    progressMax?: number;
    includeColumns?: string[]; // active_count | completed_count | overdue_count | last_activity
  }): Promise<{
    items: (UserDto & { inviteExpired?: boolean })[];
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  }> {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25));
    const { col, dir } = this.parseSort(query.sort);

    // Validation: progress bounds only meaningful with a course filter (M5 §1).
    if ((query.progressMin != null || query.progressMax != null) && !query.enrolledInCourseId) {
      throw new BadRequestException({ code: 'validation_error', message: 'progress_min/max require enrolled_in_course_id.' });
    }
    for (const v of [query.progressMin, query.progressMax]) {
      if (v != null && (v < 0 || v > 100)) throw new BadRequestException({ code: 'validation_error', message: 'progress must be 0-100.' });
    }

    return this.tenantDb.runInTenant(async (m) => {
      const qb = m.getRepository(User).createQueryBuilder('u').where('u.deletedAt IS NULL');

      if (query.status) {
        qb.andWhere('u.status IN (:...statuses)', {
          statuses: query.status.split(',').map((s) => s.trim()),
        });
      } else {
        qb.andWhere("u.status IN ('active','locked','pending_invite')");
      }
      if (query.role) {
        qb.andWhere(
          'EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = :role)',
          { role: query.role },
        );
      }
      if (query.departmentId) qb.andWhere('u.departmentId = :deptId', { deptId: query.departmentId });
      if (query.managerId) qb.andWhere('u.managerId = :managerId', { managerId: query.managerId });
      if (query.q?.trim()) {
        // Email is encrypted, so it can't be matched with ILIKE. A term that
        // looks like a full address is matched exactly via its HMAC; anything
        // else searches the plaintext columns as before.
        const term = query.q.trim();
        const clauses = ['u.name ILIKE :q', 'u.designation ILIKE :q', 'u.employeeId ILIKE :q'];
        const params: Record<string, string> = { q: `%${term}%` };
        if (LOOKS_LIKE_EMAIL.test(term)) {
          clauses.push('u.emailHash = :emailHash');
          params.emailHash = emailHash(term);
        }
        qb.andWhere(`(${clauses.join(' OR ')})`, params);
      }

      // Enrolment-based filters (M5 §1)
      if (query.enrolledInCourseId) {
        let sub = 'EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.course_id = :courseId';
        if (query.progressMin != null) sub += ' AND e.progress_percent >= :pmin';
        if (query.progressMax != null) sub += ' AND e.progress_percent <= :pmax';
        sub += ')';
        qb.andWhere(sub, { courseId: query.enrolledInCourseId, pmin: query.progressMin, pmax: query.progressMax });
      }
      switch (query.enrolmentStatus) {
        case 'active':
          qb.andWhere("EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.status='active')");
          break;
        case 'completed':
          qb.andWhere("EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.status='completed')");
          break;
        case 'overdue':
          qb.andWhere('EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.is_overdue = true)');
          break;
        case 'not_enrolled_in_any':
          qb.andWhere('NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id)');
          break;
        default:
          break;
      }

      const [users, totalItems] = await qb
        .orderBy(col, dir)
        .skip((page - 1) * pageSize)
        .take(pageSize)
        .getManyAndCount();

      const expiryByUser = await this.activeInviteExpiry(m, users.map((u) => u.id));
      const cols = query.includeColumns ?? [];
      const aggByUser = cols.length ? await this.userAggregates(m, users.map((u) => u.id)) : null;

      const items: (UserDto & { inviteExpired?: boolean })[] = [];
      for (const u of users) {
        const dto = await buildUserDto(m, u.id);
        if (!dto) continue;
        if (dto.status === 'pending_invite') {
          const exp = expiryByUser.get(u.id);
          (dto as UserDto & { inviteExpired?: boolean }).inviteExpired =
            !exp || exp.getTime() < Date.now();
        }
        if (aggByUser) {
          const a = aggByUser.get(u.id);
          const withCols = dto as unknown as Record<string, unknown>;
          if (cols.includes('active_count')) withCols.activeCount = a?.active ?? 0;
          if (cols.includes('completed_count')) withCols.completedCount = a?.completed ?? 0;
          if (cols.includes('overdue_count')) withCols.overdueCount = a?.overdue ?? 0;
          if (cols.includes('last_activity')) withCols.lastActivity = a?.lastActivity ?? null;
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

  /** Per-user enrolment aggregates for the M5 optional columns. */
  private async userAggregates(m: EntityManager, ids: string[]): Promise<Map<string, { active: number; completed: number; overdue: number; lastActivity: string | null }>> {
    const map = new Map<string, { active: number; completed: number; overdue: number; lastActivity: string | null }>();
    if (!ids.length) return map;
    const rows = await m.query(
      `SELECT user_id,
              COUNT(*) FILTER (WHERE status='active')::int active,
              COUNT(*) FILTER (WHERE status='completed')::int completed,
              COUNT(*) FILTER (WHERE is_overdue)::int overdue,
              MAX(last_accessed_at) last_activity
       FROM enrolments WHERE user_id = ANY($1::uuid[]) GROUP BY user_id`,
      [ids],
    );
    for (const r of rows) {
      map.set(r.user_id, {
        active: r.active, completed: r.completed, overdue: r.overdue,
        lastActivity: r.last_activity ? new Date(r.last_activity).toISOString() : null,
      });
    }
    return map;
  }

  // ---- GET /users/{id} ------------------------------------------------------
  async getDetail(id: string): Promise<UserDetailDto> {
    return this.tenantDb.runInTenant(async (m) => {
      const base = await buildUserDto(m, id);
      if (!base) throw this.userNotFound();

      const user = await m.getRepository(User).findOne({
        where: { id },
        select: {
          id: true,
          lastLoginAt: true,
          lastLoginCountry: true,
          joiningDate: true,
          invitedBy: true,
        },
      });
      const inviteRepo = m.getRepository(InviteToken);
      const resent = await inviteRepo.count({ where: { userId: id } });
      const activeInvite = await inviteRepo.findOne({
        where: { userId: id, usedAt: IsNull(), invalidatedAt: IsNull() },
        order: { expiresAt: 'DESC' },
        select: { expiresAt: true },
      });
      const inviterName =
        user?.invitedBy != null
          ? (await this.userNameMap(m, [user.invitedBy])).get(user.invitedBy) ?? ''
          : null;

      const { singleWorkspace, ...twoFactor } = await this.twoFactorInfo(id);
      return {
        ...base,
        twoFactor,
        /** Admin may set this person's password: one workspace only, not deactivated (DEC-23). */
        canSetPassword: singleWorkspace && base.status !== 'deactivated',
        lastLoginAt: user?.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
        lastLoginCountry: user?.lastLoginCountry ?? null,
        invitedBy: user?.invitedBy ? { id: user.invitedBy, name: inviterName ?? '' } : null,
        joiningDate: user?.joiningDate ?? null,
        inviteExpired:
          base.status === 'pending_invite'
            ? !activeInvite || activeInvite.expiresAt.getTime() < Date.now()
            : false,
        inviteResentCount: resent,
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
        // The email is the person's login (shared by all their workspaces), so
        // a workspace admin may change it only while the person belongs to this
        // workspace alone, and only to an address no other login uses (DEC-23).
        if (user.identityId) {
          const memberships = await this.identities.memberships(user.identityId);
          if (memberships.length > 1) {
            throw new ConflictException({
              code: 'EMAIL_SHARED_LOGIN',
              message: 'This person uses the same login in other workspaces, so the email cannot be changed here.',
            });
          }
          if (await this.identities.findByEmail(newEmail, m)) {
            throw new ConflictException({
              code: 'EMAIL_TAKEN',
              message: 'Another ElevityHub login already uses this email.',
            });
          }
          await this.identities.update(user.identityId, {
            email: newEmail,
            emailHash: emailHash(newEmail),
            emailUnproven: true,
          });
        }
        // Both columns move together — the hash is the look-up key, the
        // ciphertext is what the UI and outbound mail read back.
        const patch = { email: newEmail, emailHash: emailHash(newEmail) };
        await repo.update(id, patch);
        await m.getRepository(UserDirectory).update({ tenantId: ctxTenantId(), tenantUserId: id }, patch);
        await m
          .getRepository(Session)
          .update(
            { userId: id, revokedAt: IsNull() },
            { revokedAt: new Date(), revokedReason: 'email_changed' },
          );
        await this.audit.logWith(m, {
          action: 'user.email_changed',
          category: 'user',
          entityType: 'user',
          entityId: id,
          entityLabel: dto.name ?? user.name,
          details: { oldEmail: maskEmail(user.email), newEmail: maskEmail(newEmail) },
        });
      }

      // roles diff
      if (dto.roles) {
        const roleRepo = m.getRepository(UserRole);
        const current = (await roleRepo.find({ where: { userId: id }, select: { role: true } })).map(
          (r) => r.role as string,
        );
        const next = new Set<string>(dto.roles);
        next.add('learner'); // implicit learner invariant
        const additions = [...next].filter((r) => !current.includes(r));
        const removals = current.filter((r) => !next.has(r) && r !== 'learner');

        if (removals.includes('tenant_admin')) {
          await this.assertNotLastAdmin(m, id);
        }
        if (additions.length > 0) {
          await this.insertRoles(m, id, additions, ctx.userId ?? null);
          for (const role of additions)
            await this.audit.logWith(m, { action: 'user.role_assigned', category: 'user', entityType: 'user', entityId: id, details: { role } });
        }
        for (const role of removals) {
          await roleRepo.delete({ userId: id, role: role as UserRole['role'] });
          await this.audit.logWith(m, { action: 'user.role_removed', category: 'user', entityType: 'user', entityId: id, details: { role } });
        }
      }

      // department change
      if (dto.departmentId !== undefined && dto.departmentId !== user.departmentId) {
        if (dto.departmentId) {
          const exists = await m
            .getRepository(Department)
            .findOne({ where: { id: dto.departmentId }, select: { id: true } });
          if (!exists) throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
        }
        await repo.update(id, { departmentId: dto.departmentId });
        changed.push('department');
      }

      // SW48, SW54: with designations by place, the shown one follows them.
      if (dto.designation !== undefined && (dto.designation ?? null) !== user.designation) {
        await this.userDesignations.changeOnlyOne(m, id, dto.designation ?? null);
      }

      // simple fields
      const patch: Partial<User> = {};
      if (dto.name !== undefined && dto.name !== user.name) { patch.name = dto.name; changed.push('name'); }
      if (dto.designation !== undefined) { patch.designation = dto.designation; changed.push('designation'); }
      if (dto.employeeId !== undefined) { patch.employeeId = dto.employeeId; changed.push('employeeId'); }
      if (dto.mobile !== undefined) { patch.mobile = dto.mobile; changed.push('mobile'); }
      if (dto.gender !== undefined && dto.gender !== user.gender) { patch.gender = dto.gender; changed.push('gender'); }
      // LF48: reporting manager, same checks as the bulk "Change manager"; null removes it.
      if (dto.managerId !== undefined && dto.managerId !== user.managerId) {
        if (dto.managerId) {
          if (dto.managerId === id) {
            throw new BadRequestException({ code: 'manager_self', message: 'A person cannot be their own reporting manager.' });
          }
          await this.assertManagerRole(m, dto.managerId);
        }
        patch.managerId = dto.managerId;
        changed.push('manager');
      }
      if (Object.keys(patch).length > 0) await repo.update(id, patch);
      if (patch.gender !== undefined) await this.audience.sync(m, { userId: id }); // SW61: courses for one gender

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

  // ---- POST /users/{id}/reset-password -------------------------------------
  /**
   * Admin-triggered password reset. The admin never sees or chooses the new
   * password: the target user gets the same emailed link they would get from
   * "forgot password" and sets it themselves. Their existing sessions stay
   * alive until the reset actually completes (resetPassword revokes them).
   */
  async triggerPasswordReset(id: string): Promise<{ sentTo: string; expiresInMin: number }> {
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id, deletedAt: IsNull() } }),
    );
    if (!user) throw this.userNotFound();
    if (user.status === 'deactivated') {
      throw new ConflictException({
        code: 'USER_DEACTIVATED',
        message: 'Reactivate this user before resetting their password.',
      });
    }
    const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
    if (!identity?.passwordHash) {
      throw new ConflictException({
        code: 'AUTH_GOOGLE_REQUIRED',
        message: 'This account signs in with Google — there is no password to reset.',
      });
    }

    const result = await this.passwordReset.sendResetLink(id);
    await this.tenantDb.runInTenant((m) =>
      this.audit.logWith(m, {
        action: 'user.password_reset_triggered',
        category: 'user',
        entityType: 'user',
        entityId: id,
        entityLabel: user.name,
        details: { sentTo: result.sentTo },
      }),
    );
    return { sentTo: result.sentTo, expiresInMin: result.expiresInMin };
  }

  // ---- POST /users/{id}/2fa/disable -----------------------------------------
  /**
   * A workspace admin turns off someone's 2FA (DEC-24 rule 7). Only for a
   * person who belongs to this workspace alone: their login is shared, so one
   * company's admin may not weaken it for other companies. Audited; the person
   * is emailed.
   */
  async disableTwoFactor(id: string): Promise<{ disabled: true }> {
    const user = await this.tenantDb.withRepo(User, (repo) => repo.findOne({ where: { id, deletedAt: IsNull() } }));
    if (!user) throw this.userNotFound();
    const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
    if (!identity?.totpEnabledAt) {
      throw new ConflictException({ code: 'TWO_FACTOR_NOT_ENABLED', message: 'Two-factor is not turned on for this person.' });
    }
    if ((await this.identities.memberships(identity.id)).length > 1) {
      throw new ConflictException({
        code: 'TWO_FACTOR_SHARED_LOGIN',
        message: 'This person uses the same login in other workspaces. They can reset two-factor themselves from the sign-in page.',
      });
    }
    await this.twoFactorService.removeNow(identity, 'turned off by your workspace admin');
    await this.tenantDb.runInTenant((m) =>
      this.audit.logWith(m, {
        action: 'user.two_factor_disabled_by_admin',
        category: 'user',
        entityType: 'user',
        entityId: id,
        entityLabel: user.name,
      }),
    );
    return { disabled: true };
  }

  private async twoFactorInfo(
    id: string,
  ): Promise<{ enabled: boolean; adminCanDisable: boolean; singleWorkspace: boolean }> {
    const user = await this.tenantDb.withRepo(User, (repo) => repo.findOne({ where: { id }, select: { id: true, identityId: true } }));
    const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
    const enabled = !!identity?.totpEnabledAt;
    const single = identity ? (await this.identities.memberships(identity.id)).length <= 1 : false;
    return { enabled, adminCanDisable: enabled && single, singleWorkspace: single };
  }

  // ---- POST /users/{id}/resend-invite --------------------------------------
  async resendInvite(
    id: string,
  ): Promise<{ invitedAt: string; expiresAt: string; emailSent: boolean }> {
    const adminId = getContext().userId!;
    const startedAt = Date.now();
    this.logger.debug(`resendInvite(${id}) — start`);
    const { email, rawToken, ...result } = await this.tenantDb.runInTenant(async (m) => {
      const user = await m.getRepository(User).findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();
      if (user.status !== 'pending_invite') {
        throw new ConflictException({ code: 'USER_ALREADY_ACTIVE', message: 'This user is already active.' });
      }
      const inviteRepo = m.getRepository(InviteToken);
      await inviteRepo.update(
        { userId: id, usedAt: IsNull(), invalidatedAt: IsNull() },
        { invalidatedAt: new Date() },
      );
      const raw = await this.issueInviteToken(m, id, adminId);
      this.logger.debug(`resendInvite(${id}) — token issued (+${Date.now() - startedAt}ms)`);
      const latest = await inviteRepo.findOne({
        where: { userId: id },
        order: { createdAt: 'DESC' },
        select: { createdAt: true, expiresAt: true },
      });
      await this.audit.logWith(m, { action: 'user.invite_resent', category: 'user', entityType: 'user', entityId: id });
      return {
        email: user.email,
        rawToken: raw,
        invitedAt: new Date(latest!.createdAt).toISOString(),
        expiresAt: new Date(latest!.expiresAt).toISOString(),
      };
    });

    this.logger.debug(`resendInvite(${id}) — committed (+${Date.now() - startedAt}ms), sending mail`);
    // The token is already committed, so a dead SMTP hop must not 500 here —
    // but the caller has to be told, or the admin sees "success" and waits for
    // an invite that was never delivered.
    const emailSent = await this.sendInvite(email, rawToken);
    if (!emailSent) {
      this.logger.warn(
        `resendInvite(${id}) — token re-issued but the invite email was NOT sent ` +
          `(check the MailService error above and the MAIL_* settings).`,
      );
    }
    this.logger.debug(`resendInvite(${id}) — done (+${Date.now() - startedAt}ms)`);
    return { ...result, emailSent };
  }

  // ---- POST /users/{id}/deactivate -----------------------------------------
  async deactivate(id: string): Promise<UserDto> {
    await this.tenantDb.runInTenant(async (m) => {
      const user = await m.getRepository(User).findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();
      await this.deactivateIn(m, user);
    });
    await this.limits.checkWarning('users'); // below 90% again → can warn again later (BP-1.8)
    return this.fetch(id);
  }

  /**
   * Everything deactivating one person means. The single and bulk actions both use it,
   * so they cannot drift apart (SEC45: bulk once left invite links working).
   */
  private async deactivateIn(m: EntityManager, user: User): Promise<void> {
    const id = user.id;
    if (user.status === 'deactivated') return; // idempotent

    const isAdmin =
      (await m.getRepository(UserRole).count({ where: { userId: id, role: 'tenant_admin' } })) > 0;
    if (isAdmin) await this.assertNotLastAdmin(m, id);

    await m.getRepository(User).update(id, { status: 'deactivated' });
    await m.getRepository(UserDirectory).update({ tenantId: ctxTenantId(), tenantUserId: id }, { status: 'deactivated' });
    await m
      .getRepository(Session)
      .update(
        { userId: id, revokedAt: IsNull() },
        { revokedAt: new Date(), revokedReason: 'user_deactivated' },
      );
    await m
      .getRepository(PasswordResetToken)
      .update(
        { userId: id, usedAt: IsNull(), expiresAt: MoreThan(new Date()) },
        { usedAt: new Date() },
      );
    await m
      .getRepository(InviteToken)
      .update(
        { userId: id, usedAt: IsNull(), invalidatedAt: IsNull() },
        { invalidatedAt: new Date() },
      );

    // clear department head if this user was one
    await m.getRepository(Department).update({ departmentHeadId: id }, { departmentHeadId: null });

    // cohort cleanup + recount affected
    const memberRepo = m.getRepository(CohortMember);
    const affected = await memberRepo.find({ where: { userId: id }, select: { cohortId: true } });
    const cohortIds = [...new Set(affected.map((r) => r.cohortId))];
    if (cohortIds.length > 0) {
      await memberRepo.delete({ userId: id });
      for (const cId of cohortIds) {
        const memberCount = await memberRepo.count({ where: { cohortId: cId } });
        await m.getRepository(Cohort).update(cId, { memberCount });
      }
    }

    await this.audit.logWith(m, {
      action: 'user.deactivated',
      category: 'user',
      entityType: 'user',
      entityId: id,
      entityLabel: user.name,
    });
  }

  // ---- POST /users/{id}/reactivate -----------------------------------------
  async reactivate(id: string): Promise<UserDto> {
    await this.tenantDb.runInTenant(async (m) => {
      const user = await m.getRepository(User).findOne({ where: { id, deletedAt: IsNull() } });
      if (!user) throw this.userNotFound();
      await this.reactivateIn(m, user);
    });
    return this.fetch(id);
  }

  /** Everything reactivating one person means; shared by the single and bulk actions (SEC45). */
  private async reactivateIn(m: EntityManager, user: User): Promise<void> {
    if (user.status !== 'deactivated') {
      throw new ConflictException({ code: 'USER_NOT_DEACTIVATED', message: 'This user is not deactivated.' });
    }
    await this.limits.assertRoomForUsers(1, m); // BP-1.8: reactivating takes a place again
    await m.getRepository(User).update(user.id, { status: 'active' });
    await m.getRepository(UserDirectory).update({ tenantId: ctxTenantId(), tenantUserId: user.id }, { status: 'active' });
    await this.audience.sync(m, { userId: user.id }); // SW61: courses ticked while the person was off
    await this.audit.logWith(m, { action: 'user.reactivated', category: 'user', entityType: 'user', entityId: user.id, entityLabel: user.name });
  }

  // ---- helpers --------------------------------------------------------------
  private fetch(id: string): Promise<UserDto> {
    return this.tenantDb.runInTenant(async (m) => {
      const dto = await buildUserDto(m, id);
      if (!dto) throw this.userNotFound();
      return dto;
    });
  }

  /** Insert roles, ignoring rows that already exist (unique on user_id+role). */
  private async insertRoles(
    m: EntityManager,
    userId: string,
    roles: string[],
    assignedBy: string | null,
  ): Promise<void> {
    if (roles.length === 0) return;
    await m
      .getRepository(UserRole)
      .createQueryBuilder()
      .insert()
      .into(UserRole)
      .values(roles.map((role) => ({ userId, role: role as UserRole['role'], assignedBy })))
      .orIgnore()
      .execute();
  }

  /** Latest active-invite expiry per user id. */
  private async activeInviteExpiry(
    m: EntityManager,
    userIds: string[],
  ): Promise<Map<string, Date>> {
    if (userIds.length === 0) return new Map();
    const rows = await m
      .getRepository(InviteToken)
      .createQueryBuilder('it')
      .select('it.userId', 'user_id')
      .addSelect('MAX(it.expiresAt)', 'expires')
      .where('it.userId IN (:...ids)', { ids: userIds })
      .andWhere('it.usedAt IS NULL')
      .andWhere('it.invalidatedAt IS NULL')
      .groupBy('it.userId')
      .getRawMany<{ user_id: string; expires: Date }>();
    return new Map(rows.map((r) => [r.user_id, new Date(r.expires)]));
  }

  private async issueInviteToken(m: EntityManager, userId: string, adminId: string): Promise<string> {
    const raw = this.tokens.newRefreshToken();
    const lookup = this.tokens.hashToken(raw);
    const bcryptHash = await this.passwords.hash(raw);
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
    const repo = m.getRepository(InviteToken);
    await repo.save(
      repo.create({
        userId,
        tokenHash: bcryptHash,
        tokenLookupHash: lookup,
        expiresAt,
        createdBy: adminId,
      }),
    );
    return raw;
  }

  /** @returns whether the invite mail actually left the box (see MailService.send). */
  private async sendInvite(email: string, rawToken: string): Promise<boolean> {
    const ctx = getContext();
    const link = tenantUrl(ctx.subdomain!, `/accept-invite?token=${rawToken}`);
    this.logger.debug(`invite sent to ${maskEmail(email)}`); // SEC93 (L7): never the link, it holds the sign-up token
    return this.mail.send({ to: email, ...inviteMail(link, INVITE_TTL_DAYS) });
  }

  private async userNameMap(
    m: EntityManager,
    ids: Array<string | null | undefined>,
  ): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (unique.length === 0) return new Map();
    const users = await m
      .getRepository(User)
      .find({ where: { id: In(unique) }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  /** LF48: a reporting manager must hold the Manager role (bulk, Invite and Edit user share this). */
  private async assertManagerRole(m: EntityManager, managerId: string): Promise<void> {
    const hasRole = await m.getRepository(UserRole).count({ where: { userId: managerId, role: 'manager' } });
    if (!hasRole) throw new BadRequestException({ code: 'manager_role_required', message: 'The reporting manager must hold the Manager role.' });
  }

  private async assertEmailFree(m: EntityManager, email: string): Promise<void> {
    const user = await m
      .getRepository(User)
      .findOne({ where: { emailHash: emailHash(email), deletedAt: IsNull() }, select: { id: true, status: true } });
    if (!user) return;
    if (user.status === 'deactivated') {
      throw new ConflictException({ code: 'USER_EMAIL_TAKEN_DEACTIVATED', message: 'This email belongs to a deactivated user.', details: { deactivatedUserId: user.id } });
    }
    if (user.status === 'pending_invite') {
      throw new ConflictException({ code: 'USER_EMAIL_TAKEN_PENDING', message: 'An invite is already pending for this email.', details: { existingUserId: user.id } });
    }
    throw new ConflictException({ code: 'USER_EMAIL_TAKEN_ACTIVE', message: 'A user with this email already exists.', details: { existingUserId: user.id } });
  }

  /** True when this person is the only active admin left (removing them would lock the workspace out). */
  private async isLastAdmin(m: EntityManager, userId: string): Promise<boolean> {
    const isAdmin = (await m.getRepository(UserRole).count({ where: { userId, role: 'tenant_admin' } })) > 0;
    return isAdmin && (await this.otherActiveAdmins(m, userId)) === 0;
  }

  private async assertNotLastAdmin(m: EntityManager, excludeUserId: string): Promise<void> {
    if ((await this.otherActiveAdmins(m, excludeUserId)) === 0) {
      throw new ConflictException({
        code: 'LAST_TENANT_ADMIN_GUARD',
        message: 'You cannot remove the last Workspace Admin. Promote another user first.',
      });
    }
  }

  private otherActiveAdmins(m: EntityManager, excludeUserId: string): Promise<number> {
    return m
      .getRepository(UserRole)
      .createQueryBuilder('ur')
      .innerJoin(User, 'u', 'u.id = ur.user_id')
      .where('ur.role = :role', { role: 'tenant_admin' })
      .andWhere("u.status IN ('active','locked')")
      .andWhere('ur.user_id <> :id', { id: excludeUserId })
      .getCount();
  }

  private parseSort(sort?: string): { col: string; dir: 'ASC' | 'DESC' } {
    const [f, d] = (sort ?? 'name:asc').split(':');
    const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    return { col: SORT_MAP[f] ?? 'u.name', dir };
  }

  private userNotFound() {
    return new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
  }
}

/** One person to add (BP-1.3): from the invite page or one import-sheet row. */
export interface NewMemberInput {
  email: string;
  name: string;
  roles: AssignableRole[];
  departmentId: string | null;
  setAsDepartmentHead: boolean;
  designation: string | null;
  employeeId: string | null;
  mobile: string | null;
  gender: Gender | null;
  managerId: string | null;
  /** Admin-chosen password (already hashed), or null to send an invite. */
  passwordHash: string | null;
  mustChangePassword: boolean;
}

export interface AddedMember {
  userId: string;
  email: string;
  /** Invite link token, or null when the admin set a password. */
  rawToken: string | null;
  /** The email already had an ElevityHub login; any admin password was ignored. */
  existingAccount: boolean;
  passwordSet: boolean;
}
