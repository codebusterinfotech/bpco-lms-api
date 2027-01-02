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
var UsersImportService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersImportService = void 0;
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const email_crypto_1 = require("../../../common/crypto/email-crypto");
const audit_service_1 = require("../../../common/services/audit.service");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const identity_service_1 = require("../../../database/identity/identity.service");
const department_entity_1 = require("../../../entities/tenant/department.entity");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const password_service_1 = require("../../auth/services/password.service");
const users_dto_1 = require("../dto/users.dto");
const users_admin_service_1 = require("./users-admin.service");
const brand_1 = require("../../../common/brand");
const ROLE_WORDS = {
    learner: 'learner',
    instructor: 'instructor',
    manager: 'manager',
    admin: 'tenant_admin',
    'tenant admin': 'tenant_admin',
    tenant_admin: 'tenant_admin',
};
const clean = (v) => (v ?? '').replace(/\s+/g, ' ').trim();
let UsersImportService = UsersImportService_1 = class UsersImportService {
    tenantDb;
    users;
    identities;
    passwords;
    audit;
    limits;
    logger = new common_1.Logger(UsersImportService_1.name);
    constructor(tenantDb, users, identities, passwords, audit, limits) {
        this.tenantDb = tenantDb;
        this.users = users;
        this.identities = identities;
        this.passwords = passwords;
        this.audit = audit;
        this.limits = limits;
    }
    async import(dto) {
        const adminId = (0, async_context_1.getContext)().userId;
        const dryRun = !!dto.dryRun;
        const mustChange = dto.mustChangePassword ?? true;
        const reports = [];
        const checked = [];
        const firstRowOfEmail = new Map();
        dto.rows.forEach((raw, index) => {
            const res = this.checkRow(raw, index);
            if ('error' in res) {
                reports.push(res.error);
                return;
            }
            const seen = firstRowOfEmail.get(res.row.email);
            if (seen !== undefined) {
                reports.push(this.error(res.row, `Same email as row ${seen + 2} of the sheet.`));
                return;
            }
            firstRowOfEmail.set(res.row.email, index);
            checked.push(res.row);
        });
        const existing = await this.existingMembers(checked.map((r) => r.email));
        const toAdd = [];
        for (const row of checked) {
            const status = existing.get(row.email);
            if (status) {
                reports.push({
                    ...this.base(row),
                    result: 'skipped',
                    message: status === 'deactivated' ? 'Already in this workspace (deactivated).' : 'Already in this workspace.',
                });
            }
            else {
                toAdd.push(row);
            }
        }
        const departments = await this.departmentsByName();
        const newDepartments = new Map();
        for (const row of toAdd) {
            if (!row.department)
                continue;
            const key = row.department.toLowerCase();
            if (departments.has(key))
                continue;
            const entry = newDepartments.get(key) ?? { name: row.department, rows: 0 };
            entry.rows += 1;
            newDepartments.set(key, entry);
        }
        if (dryRun) {
            const usage = await this.limits.usage();
            let room = usage.users.max ? Math.max(0, usage.users.max - usage.users.used) : Infinity;
            const overMessage = usage.users.max ? await this.limits.userLimitMessage() : '';
            for (const row of toAdd) {
                if (room <= 0) {
                    reports.push(this.error(row, overMessage));
                    continue;
                }
                room -= 1;
                reports.push(await this.preview(row, departments, newDepartments));
            }
            return this.finish(true, reports, newDepartments);
        }
        for (const [key, entry] of newDepartments) {
            departments.set(key, await this.createDepartment(entry.name));
        }
        const added = [];
        for (const row of toAdd) {
            try {
                const dept = row.department ? departments.get(row.department.toLowerCase()) : null;
                const passwordHash = row.password ? await this.passwords.hash(row.password) : null;
                const member = await this.tenantDb.runInTenant(async (m) => {
                    const taken = await m
                        .getRepository(user_entity_1.User)
                        .findOne({ where: { emailHash: (0, email_crypto_1.emailHash)(row.email), deletedAt: (0, typeorm_1.IsNull)() }, select: { id: true } });
                    if (taken)
                        return null;
                    await this.limits.assertRoomForUsers(1, m);
                    return this.users.insertMember(m, {
                        email: row.email,
                        name: row.name,
                        roles: row.roles,
                        departmentId: dept?.id ?? null,
                        setAsDepartmentHead: false,
                        designation: row.designation,
                        employeeId: row.employeeId,
                        mobile: row.mobile,
                        gender: null,
                        managerId: null,
                        passwordHash,
                        mustChangePassword: mustChange,
                    }, adminId, 'import');
                });
                if (!member) {
                    reports.push({ ...this.base(row), result: 'skipped', message: 'Already in this workspace.' });
                    continue;
                }
                added.push(member);
                reports.push({
                    ...this.base(row),
                    department: dept?.name ?? null,
                    newDepartment: !!row.department && newDepartments.has(row.department.toLowerCase()),
                    ...this.outcome(member, !!row.password),
                });
            }
            catch (err) {
                const limitHit = err.getResponse?.();
                if (limitHit?.code === 'USER_LIMIT_REACHED') {
                    reports.push(this.error(row, limitHit.message ?? 'User limit reached.'));
                    continue;
                }
                this.logger.error(`import row ${row.index} (${(0, email_crypto_1.maskEmail)(row.email)}) failed: ${err.message}`);
                reports.push(this.error(row, 'Could not add this person. Try this row again.'));
            }
        }
        const report = this.finish(false, reports, newDepartments);
        await this.tenantDb.runInTenant((m) => this.audit.logWith(m, {
            action: 'users.import',
            category: 'user',
            entityType: 'user',
            entityLabel: `Import of ${dto.rows.length} rows`,
            details: { counts: report.counts, newDepartments: report.newDepartments.map((d) => d.name), mustChangePassword: mustChange },
        }));
        void this.sendWelcomes(added);
        await this.limits.checkWarning('users');
        return report;
    }
    checkRow(raw, index) {
        const email = clean(raw.email).toLowerCase();
        const name = clean(raw.name);
        const row = {
            index,
            email,
            name,
            password: raw.password ? raw.password.trim() || null : null,
            roles: ['learner'],
            department: clean(raw.department) || null,
            designation: clean(raw.designation) || null,
            employeeId: clean(raw.employeeId) || null,
            mobile: clean(raw.mobile) || null,
        };
        const fail = (message) => ({ error: this.error(row, message) });
        if (!email)
            return fail('Email is missing.');
        if (email.length > 255 || !(0, class_validator_1.isEmail)(email))
            return fail('Email is not valid.');
        if (!name)
            return fail('Name is missing.');
        if (name.length > 255)
            return fail('Name is too long (255 characters at most).');
        if (row.password !== null) {
            if (row.password.length < 8 || row.password.length > 72 || !users_dto_1.PASSWORD_RULE.test(row.password)) {
                return fail('Password must be 8 to 72 characters with at least one letter and one number.');
            }
        }
        const words = clean(raw.role)
            .split(/[,;]/)
            .map((w) => w.trim().toLowerCase())
            .filter(Boolean);
        if (words.length) {
            const roles = new Set();
            for (const w of words) {
                const role = ROLE_WORDS[w];
                if (!role)
                    return fail(`Unknown role "${w}". Use learner, instructor, manager or admin.`);
                roles.add(role);
            }
            row.roles = [...roles];
        }
        if (row.department && row.department.length > 255)
            return fail('Department name is too long (255 characters at most).');
        if (row.designation && row.designation.length > 255)
            return fail('Designation is too long (255 characters at most).');
        if (row.employeeId && row.employeeId.length > 100)
            return fail('Employee ID is too long (100 characters at most).');
        if (row.mobile && row.mobile.length > 20)
            return fail('Mobile number is too long (20 characters at most).');
        return { row };
    }
    async preview(row, departments, newDepartments) {
        const key = row.department?.toLowerCase();
        const department = key ? (departments.get(key)?.name ?? newDepartments.get(key).name) : null;
        const identity = await this.identities.findByEmail(row.email);
        let existingLogin = false;
        if (identity) {
            existingLogin = !!identity.passwordHash || (await this.identities.memberships(identity.id)).length > 0;
        }
        const result = existingLogin
            ? 'existing_login_invited'
            : row.password
                ? 'added_with_password'
                : 'invite_sent';
        return {
            ...this.base(row),
            department,
            newDepartment: !!key && !departments.has(key),
            result,
            ...(existingLogin && row.password ? { message: (0, brand_1.brandText)('Has an ElevityHub login already: password not used.') } : {}),
        };
    }
    outcome(member, hadPassword) {
        if (member.passwordSet)
            return { result: 'added_with_password' };
        if (member.existingAccount) {
            return {
                result: 'existing_login_invited',
                ...(hadPassword ? { message: (0, brand_1.brandText)('Has an ElevityHub login already: password not used.') } : {}),
            };
        }
        return { result: 'invite_sent' };
    }
    base(row) {
        return {
            index: row.index,
            email: row.email,
            name: row.name,
            result: 'error',
            roles: row.roles,
            department: row.department,
        };
    }
    error(row, message) {
        return { ...this.base(row), result: 'error', message };
    }
    finish(dryRun, rows, newDepartments) {
        rows.sort((a, b) => a.index - b.index);
        const counts = {
            added_with_password: 0,
            invite_sent: 0,
            existing_login_invited: 0,
            skipped: 0,
            error: 0,
        };
        for (const r of rows)
            counts[r.result] += 1;
        return { dryRun, rows, counts, newDepartments: [...newDepartments.values()] };
    }
    async existingMembers(emails) {
        if (emails.length === 0)
            return new Map();
        const byHash = new Map(emails.map((e) => [(0, email_crypto_1.emailHash)(e), e]));
        const rows = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.find({
            where: { emailHash: (0, typeorm_1.In)([...byHash.keys()]), deletedAt: (0, typeorm_1.IsNull)() },
            select: { id: true, emailHash: true, status: true },
        }));
        return new Map(rows.map((u) => [byHash.get(u.emailHash), u.status]));
    }
    async departmentsByName() {
        const rows = await this.tenantDb.withRepo(department_entity_1.Department, (repo) => repo.find({ select: { id: true, name: true } }));
        return new Map(rows.map((d) => [d.name.toLowerCase(), { id: d.id, name: d.name }]));
    }
    async createDepartment(name) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(department_entity_1.Department);
            const saved = await repo.save(repo.create({ name, shortCode: null, description: null, departmentHeadId: null }));
            await this.audit.logWith(m, {
                action: 'department.created',
                category: 'department',
                entityType: 'department',
                entityId: saved.id,
                entityLabel: saved.name,
                details: { name: saved.name, source: 'import' },
            });
            return { id: saved.id, name: saved.name };
        });
    }
    async sendWelcomes(added) {
        for (const member of added) {
            try {
                await this.users.sendWelcome(member);
            }
            catch (err) {
                this.logger.error(`import email to ${(0, email_crypto_1.maskEmail)(member.email)} failed: ${err.message}`);
            }
        }
    }
};
exports.UsersImportService = UsersImportService;
exports.UsersImportService = UsersImportService = UsersImportService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        users_admin_service_1.UsersAdminService,
        identity_service_1.IdentityService,
        password_service_1.PasswordService,
        audit_service_1.AuditService,
        workspace_limits_service_1.WorkspaceLimitsService])
], UsersImportService);
//# sourceMappingURL=users-import.service.js.map