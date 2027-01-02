"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var UsersAdminService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersAdminService = void 0;
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const tenant_url_1 = require("../../../common/tenant-url");
const mail_service_1 = require("../../../common/services/mail.service");
const mail_templates_1 = require("../../../common/services/mail-templates");
const identity_entity_1 = require("../../../entities/public/identity.entity");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const user_role_entity_1 = require("../../../entities/tenant/user-role.entity");
const department_entity_1 = require("../../../entities/tenant/department.entity");
const invite_token_entity_1 = require("../../../entities/tenant/invite-token.entity");
const session_entity_1 = require("../../../entities/tenant/session.entity");
const password_reset_token_entity_1 = require("../../../entities/tenant/password-reset-token.entity");
const cohort_member_entity_1 = require("../../../entities/tenant/cohort-member.entity");
const cohort_entity_1 = require("../../../entities/tenant/cohort.entity");
const user_directory_entity_1 = require("../../../entities/public/user-directory.entity");
const identity_service_1 = require("../../../database/identity/identity.service");
const two_factor_service_1 = require("../../auth/services/two-factor.service");
const user_designations_service_1 = require("./user-designations.service");
const audit_service_1 = require("../../../common/services/audit.service");
const token_service_1 = require("../../auth/services/token.service");
const password_service_1 = require("../../auth/services/password.service");
const user_mapper_1 = require("../user-mapper");
const crypto_1 = require("crypto");
const admin_enrolments_service_1 = require("../../enrolments/admin-enrolments.service");
const email_crypto_1 = require("../../../common/crypto/email-crypto");
const password_reset_service_1 = require("../../auth/services/password-reset.service");
const audience_sync_service_1 = require("../../enrolments/audience-sync.service");
const INVITE_TTL_DAYS = 7;
const LOOKS_LIKE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const BULK_IDEMPOTENCY = new Map();
const SORT_MAP = {
    name: 'u.name',
    email: 'u.name',
    createdAt: 'u.createdAt',
    lastLoginAt: 'u.lastLoginAt',
    status: 'u.status',
};
let UsersAdminService = UsersAdminService_1 = class UsersAdminService {
    tenantDb;
    audit;
    tokens;
    passwords;
    enrolments;
    passwordReset;
    mail;
    identities;
    twoFactorService;
    limits;
    userDesignations;
    audience;
    logger = new common_1.Logger(UsersAdminService_1.name);
    constructor(tenantDb, audit, tokens, passwords, enrolments, passwordReset, mail, identities, twoFactorService, limits, userDesignations, audience) {
        this.tenantDb = tenantDb;
        this.audit = audit;
        this.tokens = tokens;
        this.passwords = passwords;
        this.enrolments = enrolments;
        this.passwordReset = passwordReset;
        this.mail = mail;
        this.identities = identities;
        this.twoFactorService = twoFactorService;
        this.limits = limits;
        this.userDesignations = userDesignations;
        this.audience = audience;
    }
    async bulkAction(body, actor, idempotencyKey) {
        const cacheKey = `${actor.tenant_id}:${idempotencyKey}`;
        const cached = BULK_IDEMPOTENCY.get(cacheKey);
        if (cached && Date.now() - cached.at < 24 * 3600 * 1000)
            return cached.body;
        const userIds = body.user_ids ?? [];
        const action = body.action ?? '';
        const params = body.params ?? {};
        if (!['transfer_department', 'change_manager', 'activate', 'deactivate', 'enrol'].includes(action)) {
            throw new common_1.BadRequestException({ code: 'invalid_bulk_action', message: 'Unsupported bulk action.' });
        }
        if (userIds.length === 0)
            throw new common_1.BadRequestException({ code: 'validation_error', message: 'No user_ids supplied.' });
        if (userIds.length > 500)
            throw new common_1.BadRequestException({ code: 'bulk_size_exceeded', message: 'Maximum 500 users per bulk action.' });
        if (action === 'enrol') {
            const res = await this.enrolments.assign({
                course_id: params.course_id,
                targets: { user_ids: userIds },
                due_date_mode: params.due_date_mode ?? 'course_default',
                due_date_value: params.due_date_value,
                leave_enrolled_as_is: true,
            }, actor, idempotencyKey);
            const s = res.summary;
            const result = {
                requested: userIds.length,
                succeeded: s.created + s.updated_due_date,
                skipped: s.skipped_duplicate + s.skipped_ended + s.skipped_deactivated_user,
                failed: 0,
                skipped_details: [],
                failed_details: [],
                audit_batch_id: null,
                notification_id: null,
            };
            BULK_IDEMPOTENCY.set(cacheKey, { at: Date.now(), body: result });
            return result;
        }
        const result = await this.tenantDb.runInTenant(async (m) => {
            const batchId = (0, crypto_1.randomUUID)();
            const userRepo = m.getRepository(user_entity_1.User);
            const users = await userRepo.find({ where: { id: (0, typeorm_1.In)(userIds) } });
            const byId = new Map(users.map((u) => [u.id, u]));
            if (action === 'change_manager') {
                await this.assertManagerRole(m, params.manager_id);
            }
            const skipped = [];
            const failed = [];
            let succeeded = 0;
            for (const id of userIds) {
                const u = byId.get(id);
                if (!u) {
                    failed.push({ user_id: id, reason: 'not_found' });
                    continue;
                }
                try {
                    if (action === 'transfer_department') {
                        const dept = params.department_id;
                        if (u.status === 'deactivated') {
                            skipped.push({ user_id: id, reason: 'user_deactivated' });
                            continue;
                        }
                        if (u.departmentId === dept) {
                            skipped.push({ user_id: id, reason: 'already_in_target_department' });
                            continue;
                        }
                        await userRepo.update({ id }, { departmentId: dept });
                        succeeded++;
                    }
                    else if (action === 'change_manager') {
                        const mgr = params.manager_id;
                        if (id === mgr) {
                            skipped.push({ user_id: id, reason: 'self_assignment' });
                            continue;
                        }
                        if (u.managerId === mgr) {
                            skipped.push({ user_id: id, reason: 'already_reporting_to_manager' });
                            continue;
                        }
                        await userRepo.update({ id }, { managerId: mgr });
                        succeeded++;
                    }
                    else if (action === 'activate') {
                        if (u.status === 'active') {
                            skipped.push({ user_id: id, reason: 'already_active' });
                            continue;
                        }
                        if (u.status !== 'deactivated') {
                            skipped.push({ user_id: id, reason: 'not_deactivated' });
                            continue;
                        }
                        if (!(await this.limits.roomForUsers(1, m))) {
                            skipped.push({ user_id: id, reason: 'user_limit_reached' });
                            continue;
                        }
                        await this.reactivateIn(m, u);
                        succeeded++;
                    }
                    else if (action === 'deactivate') {
                        if (u.status === 'deactivated') {
                            skipped.push({ user_id: id, reason: 'already_deactivated' });
                            continue;
                        }
                        if (await this.isLastAdmin(m, id)) {
                            skipped.push({ user_id: id, reason: 'last_tenant_admin' });
                            continue;
                        }
                        await this.deactivateIn(m, u);
                        succeeded++;
                    }
                }
                catch {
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
        if (action === 'deactivate' || action === 'activate')
            await this.limits.checkWarning('users');
        BULK_IDEMPOTENCY.set(cacheKey, { at: Date.now(), body: result });
        return result;
    }
    async create(dto) {
        const ctx = (0, async_context_1.getContext)();
        const adminId = ctx.userId;
        const email = dto.email.toLowerCase();
        const passwordHash = dto.password ? await this.passwords.hash(dto.password) : null;
        const added = await this.tenantDb.runInTenant(async (m) => {
            await this.assertEmailFree(m, email);
            await this.limits.assertRoomForUsers(1, m);
            if (dto.managerId)
                await this.assertManagerRole(m, dto.managerId);
            if (dto.departmentId) {
                const dept = await m
                    .getRepository(department_entity_1.Department)
                    .findOne({ where: { id: dto.departmentId }, select: { id: true, departmentHeadId: true } });
                if (!dept) {
                    throw new common_1.NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
                }
                if (dto.setAsDepartmentHead && dept.departmentHeadId) {
                    throw new common_1.BadRequestException({
                        code: 'DEPARTMENT_HEAD_INVALID',
                        message: 'This department already has a head. Change it on the Departments page.',
                    });
                }
            }
            else if (dto.setAsDepartmentHead) {
                throw new common_1.BadRequestException({
                    code: 'DEPARTMENT_HEAD_INVALID',
                    message: 'Cannot set as department head without a department.',
                });
            }
            return this.insertMember(m, {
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
            }, adminId, 'manual');
        });
        await this.sendWelcome(added);
        await this.limits.checkWarning('users');
        return {
            ...(await this.fetch(added.userId)),
            existingAccount: added.existingAccount,
            passwordSet: added.passwordSet,
        };
    }
    async insertMember(m, input, adminId, source) {
        const ctx = (0, async_context_1.getContext)();
        const { email } = input;
        const found = await this.identities.findOrCreate(m, email);
        const { created } = found;
        const clearedUnproven = !created && found.identity.emailUnproven;
        const identity = created ? found.identity : await this.identities.clearUnprovenLogin(m, found.identity);
        let passwordSet = false;
        if (input.passwordHash) {
            const unused = created || (!identity.passwordHash && (await this.identities.memberships(identity.id)).length === 0);
            if (unused) {
                await m.getRepository(identity_entity_1.Identity).update(identity.id, {
                    passwordHash: input.passwordHash,
                    passwordChangedAt: new Date(),
                    mustChangePassword: input.mustChangePassword,
                    emailUnproven: true,
                });
                passwordSet = true;
            }
        }
        const existingAccount = !created && !passwordSet && !clearedUnproven;
        const status = passwordSet ? 'active' : 'pending_invite';
        const userRepo = m.getRepository(user_entity_1.User);
        const saved = await userRepo.save(userRepo.create({
            email,
            emailHash: (0, email_crypto_1.emailHash)(email),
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
        }));
        const newId = saved.id;
        const roles = new Set(input.roles);
        roles.add('learner');
        await this.insertRoles(m, newId, [...roles], adminId);
        const dirRepo = m.getRepository(user_directory_entity_1.UserDirectory);
        await dirRepo.save(dirRepo.create({
            email,
            emailHash: (0, email_crypto_1.emailHash)(email),
            identityId: identity.id,
            tenantId: ctx.tenantId,
            tenantUserId: newId,
            status,
        }));
        if (input.departmentId) {
            if (input.setAsDepartmentHead) {
                await m
                    .getRepository(department_entity_1.Department)
                    .update({ id: input.departmentId, departmentHeadId: (0, typeorm_1.IsNull)() }, { departmentHeadId: newId });
            }
        }
        const rawToken = passwordSet ? null : await this.issueInviteToken(m, newId, adminId);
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
    async sendWelcome(added) {
        if (added.rawToken)
            return this.sendInvite(added.email, added.rawToken);
        if (added.passwordSet) {
            const link = (0, tenant_url_1.tenantUrl)((0, async_context_1.getContext)().subdomain, '/login');
            return this.mail.send({ to: added.email, ...(0, mail_templates_1.accountReadyMail)(link) });
        }
        return false;
    }
    async setPassword(id, dto) {
        const adminId = (0, async_context_1.getContext)().userId;
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } }));
        if (!user)
            throw this.userNotFound();
        if (user.status === 'deactivated') {
            throw new common_1.ConflictException({
                code: 'USER_DEACTIVATED',
                message: 'Reactivate this user before setting their password.',
            });
        }
        const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
        if (!identity)
            throw this.userNotFound();
        if ((await this.identities.memberships(identity.id)).length > 1) {
            throw new common_1.ConflictException({
                code: 'PASSWORD_SHARED_LOGIN',
                message: 'This person uses the same login in other workspaces, so you cannot set their password. Send them a reset link instead.',
            });
        }
        const mustChange = dto.mustChangePassword ?? true;
        await this.identities.adminSetPassword(identity.id, await this.passwords.hash(dto.password), mustChange);
        const activated = user.status === 'pending_invite';
        await this.tenantDb.runInTenant(async (m) => {
            if (activated) {
                await m.getRepository(user_entity_1.User).update(id, { status: 'active' });
                await m.getRepository(user_directory_entity_1.UserDirectory).update({ tenantId: (0, async_context_1.ctxTenantId)(), tenantUserId: id }, { status: 'active' });
                await m
                    .getRepository(invite_token_entity_1.InviteToken)
                    .update({ userId: id, usedAt: (0, typeorm_1.IsNull)(), invalidatedAt: (0, typeorm_1.IsNull)() }, { invalidatedAt: new Date() });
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
        const link = (0, tenant_url_1.tenantUrl)((0, async_context_1.getContext)().subdomain, '/login');
        await this.mail.send({
            to: user.email,
            ...(activated ? (0, mail_templates_1.accountReadyMail)(link) : (0, mail_templates_1.passwordSetByAdminMail)(link)),
        });
        return { passwordSet: true, mustChangePassword: mustChange, activated };
    }
    async list(query) {
        const page = Math.max(1, query.page ?? 1);
        const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25));
        const { col, dir } = this.parseSort(query.sort);
        if ((query.progressMin != null || query.progressMax != null) && !query.enrolledInCourseId) {
            throw new common_1.BadRequestException({ code: 'validation_error', message: 'progress_min/max require enrolled_in_course_id.' });
        }
        for (const v of [query.progressMin, query.progressMax]) {
            if (v != null && (v < 0 || v > 100))
                throw new common_1.BadRequestException({ code: 'validation_error', message: 'progress must be 0-100.' });
        }
        return this.tenantDb.runInTenant(async (m) => {
            const qb = m.getRepository(user_entity_1.User).createQueryBuilder('u').where('u.deletedAt IS NULL');
            if (query.status) {
                qb.andWhere('u.status IN (:...statuses)', {
                    statuses: query.status.split(',').map((s) => s.trim()),
                });
            }
            else {
                qb.andWhere("u.status IN ('active','locked','pending_invite')");
            }
            if (query.role) {
                qb.andWhere('EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = :role)', { role: query.role });
            }
            if (query.departmentId)
                qb.andWhere('u.departmentId = :deptId', { deptId: query.departmentId });
            if (query.managerId)
                qb.andWhere('u.managerId = :managerId', { managerId: query.managerId });
            if (query.q?.trim()) {
                const term = query.q.trim();
                const clauses = ['u.name ILIKE :q', 'u.designation ILIKE :q', 'u.employeeId ILIKE :q'];
                const params = { q: `%${term}%` };
                if (LOOKS_LIKE_EMAIL.test(term)) {
                    clauses.push('u.emailHash = :emailHash');
                    params.emailHash = (0, email_crypto_1.emailHash)(term);
                }
                qb.andWhere(`(${clauses.join(' OR ')})`, params);
            }
            if (query.enrolledInCourseId) {
                let sub = 'EXISTS (SELECT 1 FROM enrolments e WHERE e.user_id = u.id AND e.course_id = :courseId';
                if (query.progressMin != null)
                    sub += ' AND e.progress_percent >= :pmin';
                if (query.progressMax != null)
                    sub += ' AND e.progress_percent <= :pmax';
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
            const items = [];
            for (const u of users) {
                const dto = await (0, user_mapper_1.buildUserDto)(m, u.id);
                if (!dto)
                    continue;
                if (dto.status === 'pending_invite') {
                    const exp = expiryByUser.get(u.id);
                    dto.inviteExpired =
                        !exp || exp.getTime() < Date.now();
                }
                if (aggByUser) {
                    const a = aggByUser.get(u.id);
                    const withCols = dto;
                    if (cols.includes('active_count'))
                        withCols.activeCount = a?.active ?? 0;
                    if (cols.includes('completed_count'))
                        withCols.completedCount = a?.completed ?? 0;
                    if (cols.includes('overdue_count'))
                        withCols.overdueCount = a?.overdue ?? 0;
                    if (cols.includes('last_activity'))
                        withCols.lastActivity = a?.lastActivity ?? null;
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
    async userAggregates(m, ids) {
        const map = new Map();
        if (!ids.length)
            return map;
        const rows = await m.query(`SELECT user_id,
              COUNT(*) FILTER (WHERE status='active')::int active,
              COUNT(*) FILTER (WHERE status='completed')::int completed,
              COUNT(*) FILTER (WHERE is_overdue)::int overdue,
              MAX(last_accessed_at) last_activity
       FROM enrolments WHERE user_id = ANY($1::uuid[]) GROUP BY user_id`, [ids]);
        for (const r of rows) {
            map.set(r.user_id, {
                active: r.active, completed: r.completed, overdue: r.overdue,
                lastActivity: r.last_activity ? new Date(r.last_activity).toISOString() : null,
            });
        }
        return map;
    }
    async getDetail(id) {
        return this.tenantDb.runInTenant(async (m) => {
            const base = await (0, user_mapper_1.buildUserDto)(m, id);
            if (!base)
                throw this.userNotFound();
            const user = await m.getRepository(user_entity_1.User).findOne({
                where: { id },
                select: {
                    id: true,
                    lastLoginAt: true,
                    lastLoginCountry: true,
                    joiningDate: true,
                    invitedBy: true,
                },
            });
            const inviteRepo = m.getRepository(invite_token_entity_1.InviteToken);
            const resent = await inviteRepo.count({ where: { userId: id } });
            const activeInvite = await inviteRepo.findOne({
                where: { userId: id, usedAt: (0, typeorm_1.IsNull)(), invalidatedAt: (0, typeorm_1.IsNull)() },
                order: { expiresAt: 'DESC' },
                select: { expiresAt: true },
            });
            const inviterName = user?.invitedBy != null
                ? (await this.userNameMap(m, [user.invitedBy])).get(user.invitedBy) ?? ''
                : null;
            const { singleWorkspace, ...twoFactor } = await this.twoFactorInfo(id);
            return {
                ...base,
                twoFactor,
                canSetPassword: singleWorkspace && base.status !== 'deactivated',
                lastLoginAt: user?.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
                lastLoginCountry: user?.lastLoginCountry ?? null,
                invitedBy: user?.invitedBy ? { id: user.invitedBy, name: inviterName ?? '' } : null,
                joiningDate: user?.joiningDate ?? null,
                inviteExpired: base.status === 'pending_invite'
                    ? !activeInvite || activeInvite.expiresAt.getTime() < Date.now()
                    : false,
                inviteResentCount: resent,
            };
        });
    }
    async update(id, dto) {
        const ctx = (0, async_context_1.getContext)();
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(user_entity_1.User);
            const user = await repo.findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } });
            if (!user)
                throw this.userNotFound();
            const changed = [];
            if (dto.email && dto.email.toLowerCase() !== user.email) {
                const newEmail = dto.email.toLowerCase();
                await this.assertEmailFree(m, newEmail);
                if (user.identityId) {
                    const memberships = await this.identities.memberships(user.identityId);
                    if (memberships.length > 1) {
                        throw new common_1.ConflictException({
                            code: 'EMAIL_SHARED_LOGIN',
                            message: 'This person uses the same login in other workspaces, so the email cannot be changed here.',
                        });
                    }
                    if (await this.identities.findByEmail(newEmail, m)) {
                        throw new common_1.ConflictException({
                            code: 'EMAIL_TAKEN',
                            message: 'Another ElevityHub login already uses this email.',
                        });
                    }
                    await this.identities.update(user.identityId, {
                        email: newEmail,
                        emailHash: (0, email_crypto_1.emailHash)(newEmail),
                        emailUnproven: true,
                    });
                }
                const patch = { email: newEmail, emailHash: (0, email_crypto_1.emailHash)(newEmail) };
                await repo.update(id, patch);
                await m.getRepository(user_directory_entity_1.UserDirectory).update({ tenantId: (0, async_context_1.ctxTenantId)(), tenantUserId: id }, patch);
                await m
                    .getRepository(session_entity_1.Session)
                    .update({ userId: id, revokedAt: (0, typeorm_1.IsNull)() }, { revokedAt: new Date(), revokedReason: 'email_changed' });
                await this.audit.logWith(m, {
                    action: 'user.email_changed',
                    category: 'user',
                    entityType: 'user',
                    entityId: id,
                    entityLabel: dto.name ?? user.name,
                    details: { oldEmail: (0, email_crypto_1.maskEmail)(user.email), newEmail: (0, email_crypto_1.maskEmail)(newEmail) },
                });
            }
            if (dto.roles) {
                const roleRepo = m.getRepository(user_role_entity_1.UserRole);
                const current = (await roleRepo.find({ where: { userId: id }, select: { role: true } })).map((r) => r.role);
                const next = new Set(dto.roles);
                next.add('learner');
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
                    await roleRepo.delete({ userId: id, role: role });
                    await this.audit.logWith(m, { action: 'user.role_removed', category: 'user', entityType: 'user', entityId: id, details: { role } });
                }
            }
            if (dto.departmentId !== undefined && dto.departmentId !== user.departmentId) {
                if (dto.departmentId) {
                    const exists = await m
                        .getRepository(department_entity_1.Department)
                        .findOne({ where: { id: dto.departmentId }, select: { id: true } });
                    if (!exists)
                        throw new common_1.NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
                }
                await repo.update(id, { departmentId: dto.departmentId });
                changed.push('department');
            }
            if (dto.designation !== undefined && (dto.designation ?? null) !== user.designation) {
                await this.userDesignations.changeOnlyOne(m, id, dto.designation ?? null);
            }
            const patch = {};
            if (dto.name !== undefined && dto.name !== user.name) {
                patch.name = dto.name;
                changed.push('name');
            }
            if (dto.designation !== undefined) {
                patch.designation = dto.designation;
                changed.push('designation');
            }
            if (dto.employeeId !== undefined) {
                patch.employeeId = dto.employeeId;
                changed.push('employeeId');
            }
            if (dto.mobile !== undefined) {
                patch.mobile = dto.mobile;
                changed.push('mobile');
            }
            if (dto.gender !== undefined && dto.gender !== user.gender) {
                patch.gender = dto.gender;
                changed.push('gender');
            }
            if (dto.managerId !== undefined && dto.managerId !== user.managerId) {
                if (dto.managerId) {
                    if (dto.managerId === id) {
                        throw new common_1.BadRequestException({ code: 'manager_self', message: 'A person cannot be their own reporting manager.' });
                    }
                    await this.assertManagerRole(m, dto.managerId);
                }
                patch.managerId = dto.managerId;
                changed.push('manager');
            }
            if (Object.keys(patch).length > 0)
                await repo.update(id, patch);
            if (patch.gender !== undefined)
                await this.audience.sync(m, { userId: id });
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
    async triggerPasswordReset(id) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } }));
        if (!user)
            throw this.userNotFound();
        if (user.status === 'deactivated') {
            throw new common_1.ConflictException({
                code: 'USER_DEACTIVATED',
                message: 'Reactivate this user before resetting their password.',
            });
        }
        const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
        if (!identity?.passwordHash) {
            throw new common_1.ConflictException({
                code: 'AUTH_GOOGLE_REQUIRED',
                message: 'This account signs in with Google — there is no password to reset.',
            });
        }
        const result = await this.passwordReset.sendResetLink(id);
        await this.tenantDb.runInTenant((m) => this.audit.logWith(m, {
            action: 'user.password_reset_triggered',
            category: 'user',
            entityType: 'user',
            entityId: id,
            entityLabel: user.name,
            details: { sentTo: result.sentTo },
        }));
        return { sentTo: result.sentTo, expiresInMin: result.expiresInMin };
    }
    async disableTwoFactor(id) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } }));
        if (!user)
            throw this.userNotFound();
        const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
        if (!identity?.totpEnabledAt) {
            throw new common_1.ConflictException({ code: 'TWO_FACTOR_NOT_ENABLED', message: 'Two-factor is not turned on for this person.' });
        }
        if ((await this.identities.memberships(identity.id)).length > 1) {
            throw new common_1.ConflictException({
                code: 'TWO_FACTOR_SHARED_LOGIN',
                message: 'This person uses the same login in other workspaces. They can reset two-factor themselves from the sign-in page.',
            });
        }
        await this.twoFactorService.removeNow(identity, 'turned off by your workspace admin');
        await this.tenantDb.runInTenant((m) => this.audit.logWith(m, {
            action: 'user.two_factor_disabled_by_admin',
            category: 'user',
            entityType: 'user',
            entityId: id,
            entityLabel: user.name,
        }));
        return { disabled: true };
    }
    async twoFactorInfo(id) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id }, select: { id: true, identityId: true } }));
        const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
        const enabled = !!identity?.totpEnabledAt;
        const single = identity ? (await this.identities.memberships(identity.id)).length <= 1 : false;
        return { enabled, adminCanDisable: enabled && single, singleWorkspace: single };
    }
    async resendInvite(id) {
        const adminId = (0, async_context_1.getContext)().userId;
        const startedAt = Date.now();
        this.logger.debug(`resendInvite(${id}) — start`);
        const { email, rawToken, ...result } = await this.tenantDb.runInTenant(async (m) => {
            const user = await m.getRepository(user_entity_1.User).findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } });
            if (!user)
                throw this.userNotFound();
            if (user.status !== 'pending_invite') {
                throw new common_1.ConflictException({ code: 'USER_ALREADY_ACTIVE', message: 'This user is already active.' });
            }
            const inviteRepo = m.getRepository(invite_token_entity_1.InviteToken);
            await inviteRepo.update({ userId: id, usedAt: (0, typeorm_1.IsNull)(), invalidatedAt: (0, typeorm_1.IsNull)() }, { invalidatedAt: new Date() });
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
                invitedAt: new Date(latest.createdAt).toISOString(),
                expiresAt: new Date(latest.expiresAt).toISOString(),
            };
        });
        this.logger.debug(`resendInvite(${id}) — committed (+${Date.now() - startedAt}ms), sending mail`);
        const emailSent = await this.sendInvite(email, rawToken);
        if (!emailSent) {
            this.logger.warn(`resendInvite(${id}) — token re-issued but the invite email was NOT sent ` +
                `(check the MailService error above and the MAIL_* settings).`);
        }
        this.logger.debug(`resendInvite(${id}) — done (+${Date.now() - startedAt}ms)`);
        return { ...result, emailSent };
    }
    async deactivate(id) {
        await this.tenantDb.runInTenant(async (m) => {
            const user = await m.getRepository(user_entity_1.User).findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } });
            if (!user)
                throw this.userNotFound();
            await this.deactivateIn(m, user);
        });
        await this.limits.checkWarning('users');
        return this.fetch(id);
    }
    async deactivateIn(m, user) {
        const id = user.id;
        if (user.status === 'deactivated')
            return;
        const isAdmin = (await m.getRepository(user_role_entity_1.UserRole).count({ where: { userId: id, role: 'tenant_admin' } })) > 0;
        if (isAdmin)
            await this.assertNotLastAdmin(m, id);
        await m.getRepository(user_entity_1.User).update(id, { status: 'deactivated' });
        await m.getRepository(user_directory_entity_1.UserDirectory).update({ tenantId: (0, async_context_1.ctxTenantId)(), tenantUserId: id }, { status: 'deactivated' });
        await m
            .getRepository(session_entity_1.Session)
            .update({ userId: id, revokedAt: (0, typeorm_1.IsNull)() }, { revokedAt: new Date(), revokedReason: 'user_deactivated' });
        await m
            .getRepository(password_reset_token_entity_1.PasswordResetToken)
            .update({ userId: id, usedAt: (0, typeorm_1.IsNull)(), expiresAt: (0, typeorm_1.MoreThan)(new Date()) }, { usedAt: new Date() });
        await m
            .getRepository(invite_token_entity_1.InviteToken)
            .update({ userId: id, usedAt: (0, typeorm_1.IsNull)(), invalidatedAt: (0, typeorm_1.IsNull)() }, { invalidatedAt: new Date() });
        await m.getRepository(department_entity_1.Department).update({ departmentHeadId: id }, { departmentHeadId: null });
        const memberRepo = m.getRepository(cohort_member_entity_1.CohortMember);
        const affected = await memberRepo.find({ where: { userId: id }, select: { cohortId: true } });
        const cohortIds = [...new Set(affected.map((r) => r.cohortId))];
        if (cohortIds.length > 0) {
            await memberRepo.delete({ userId: id });
            for (const cId of cohortIds) {
                const memberCount = await memberRepo.count({ where: { cohortId: cId } });
                await m.getRepository(cohort_entity_1.Cohort).update(cId, { memberCount });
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
    async reactivate(id) {
        await this.tenantDb.runInTenant(async (m) => {
            const user = await m.getRepository(user_entity_1.User).findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } });
            if (!user)
                throw this.userNotFound();
            await this.reactivateIn(m, user);
        });
        return this.fetch(id);
    }
    async reactivateIn(m, user) {
        if (user.status !== 'deactivated') {
            throw new common_1.ConflictException({ code: 'USER_NOT_DEACTIVATED', message: 'This user is not deactivated.' });
        }
        await this.limits.assertRoomForUsers(1, m);
        await m.getRepository(user_entity_1.User).update(user.id, { status: 'active' });
        await m.getRepository(user_directory_entity_1.UserDirectory).update({ tenantId: (0, async_context_1.ctxTenantId)(), tenantUserId: user.id }, { status: 'active' });
        await this.audience.sync(m, { userId: user.id });
        await this.audit.logWith(m, { action: 'user.reactivated', category: 'user', entityType: 'user', entityId: user.id, entityLabel: user.name });
    }
    fetch(id) {
        return this.tenantDb.runInTenant(async (m) => {
            const dto = await (0, user_mapper_1.buildUserDto)(m, id);
            if (!dto)
                throw this.userNotFound();
            return dto;
        });
    }
    async insertRoles(m, userId, roles, assignedBy) {
        if (roles.length === 0)
            return;
        await m
            .getRepository(user_role_entity_1.UserRole)
            .createQueryBuilder()
            .insert()
            .into(user_role_entity_1.UserRole)
            .values(roles.map((role) => ({ userId, role: role, assignedBy })))
            .orIgnore()
            .execute();
    }
    async activeInviteExpiry(m, userIds) {
        if (userIds.length === 0)
            return new Map();
        const rows = await m
            .getRepository(invite_token_entity_1.InviteToken)
            .createQueryBuilder('it')
            .select('it.userId', 'user_id')
            .addSelect('MAX(it.expiresAt)', 'expires')
            .where('it.userId IN (:...ids)', { ids: userIds })
            .andWhere('it.usedAt IS NULL')
            .andWhere('it.invalidatedAt IS NULL')
            .groupBy('it.userId')
            .getRawMany();
        return new Map(rows.map((r) => [r.user_id, new Date(r.expires)]));
    }
    async issueInviteToken(m, userId, adminId) {
        const raw = this.tokens.newRefreshToken();
        const lookup = this.tokens.hashToken(raw);
        const bcryptHash = await this.passwords.hash(raw);
        const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
        const repo = m.getRepository(invite_token_entity_1.InviteToken);
        await repo.save(repo.create({
            userId,
            tokenHash: bcryptHash,
            tokenLookupHash: lookup,
            expiresAt,
            createdBy: adminId,
        }));
        return raw;
    }
    async sendInvite(email, rawToken) {
        const ctx = (0, async_context_1.getContext)();
        const link = (0, tenant_url_1.tenantUrl)(ctx.subdomain, `/accept-invite?token=${rawToken}`);
        this.logger.debug(`invite sent to ${(0, email_crypto_1.maskEmail)(email)}`);
        return this.mail.send({ to: email, ...(0, mail_templates_1.inviteMail)(link, INVITE_TTL_DAYS) });
    }
    async userNameMap(m, ids) {
        const unique = [...new Set(ids.filter((x) => !!x))];
        if (unique.length === 0)
            return new Map();
        const users = await m
            .getRepository(user_entity_1.User)
            .find({ where: { id: (0, typeorm_1.In)(unique) }, select: { id: true, name: true } });
        return new Map(users.map((u) => [u.id, u.name]));
    }
    async assertManagerRole(m, managerId) {
        const hasRole = await m.getRepository(user_role_entity_1.UserRole).count({ where: { userId: managerId, role: 'manager' } });
        if (!hasRole)
            throw new common_1.BadRequestException({ code: 'manager_role_required', message: 'The reporting manager must hold the Manager role.' });
    }
    async assertEmailFree(m, email) {
        const user = await m
            .getRepository(user_entity_1.User)
            .findOne({ where: { emailHash: (0, email_crypto_1.emailHash)(email), deletedAt: (0, typeorm_1.IsNull)() }, select: { id: true, status: true } });
        if (!user)
            return;
        if (user.status === 'deactivated') {
            throw new common_1.ConflictException({ code: 'USER_EMAIL_TAKEN_DEACTIVATED', message: 'This email belongs to a deactivated user.', details: { deactivatedUserId: user.id } });
        }
        if (user.status === 'pending_invite') {
            throw new common_1.ConflictException({ code: 'USER_EMAIL_TAKEN_PENDING', message: 'An invite is already pending for this email.', details: { existingUserId: user.id } });
        }
        throw new common_1.ConflictException({ code: 'USER_EMAIL_TAKEN_ACTIVE', message: 'A user with this email already exists.', details: { existingUserId: user.id } });
    }
    async isLastAdmin(m, userId) {
        const isAdmin = (await m.getRepository(user_role_entity_1.UserRole).count({ where: { userId, role: 'tenant_admin' } })) > 0;
        return isAdmin && (await this.otherActiveAdmins(m, userId)) === 0;
    }
    async assertNotLastAdmin(m, excludeUserId) {
        if ((await this.otherActiveAdmins(m, excludeUserId)) === 0) {
            throw new common_1.ConflictException({
                code: 'LAST_TENANT_ADMIN_GUARD',
                message: 'You cannot remove the last Workspace Admin. Promote another user first.',
            });
        }
    }
    otherActiveAdmins(m, excludeUserId) {
        return m
            .getRepository(user_role_entity_1.UserRole)
            .createQueryBuilder('ur')
            .innerJoin(user_entity_1.User, 'u', 'u.id = ur.user_id')
            .where('ur.role = :role', { role: 'tenant_admin' })
            .andWhere("u.status IN ('active','locked')")
            .andWhere('ur.user_id <> :id', { id: excludeUserId })
            .getCount();
    }
    parseSort(sort) {
        const [f, d] = (sort ?? 'name:asc').split(':');
        const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
        return { col: SORT_MAP[f] ?? 'u.name', dir };
    }
    userNotFound() {
        return new common_1.NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }
};
exports.UsersAdminService = UsersAdminService;
exports.UsersAdminService = UsersAdminService = UsersAdminService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService,
        token_service_1.TokenService,
        password_service_1.PasswordService,
        admin_enrolments_service_1.AdminEnrolmentsService,
        password_reset_service_1.PasswordResetService,
        mail_service_1.MailService,
        identity_service_1.IdentityService,
        two_factor_service_1.TwoFactorService,
        workspace_limits_service_1.WorkspaceLimitsService,
        user_designations_service_1.UserDesignationsService,
        audience_sync_service_1.AudienceSyncService])
], UsersAdminService);
//# sourceMappingURL=users-admin.service.js.map