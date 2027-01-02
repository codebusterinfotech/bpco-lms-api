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
Object.defineProperty(exports, "__esModule", { value: true });
exports.CohortsService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const cohort_entity_1 = require("../../../entities/tenant/cohort.entity");
const cohort_member_entity_1 = require("../../../entities/tenant/cohort-member.entity");
const department_entity_1 = require("../../../entities/tenant/department.entity");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const user_role_entity_1 = require("../../../entities/tenant/user-role.entity");
const audit_service_1 = require("../../../common/services/audit.service");
const SORT_MAP = {
    name: 'c.name',
    memberCount: 'c.memberCount',
    createdAt: 'c.createdAt',
    archivedAt: 'c.archivedAt',
};
let CohortsService = class CohortsService {
    tenantDb;
    audit;
    constructor(tenantDb, audit) {
        this.tenantDb = tenantDb;
        this.audit = audit;
    }
    async list(query) {
        const page = Math.max(1, query.page ?? 1);
        const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25));
        const status = query.status ?? 'active';
        return this.tenantDb.runInTenant(async (m) => {
            const qb = m.getRepository(cohort_entity_1.Cohort).createQueryBuilder('c');
            if (status !== 'all')
                qb.andWhere('c.status = :status', { status });
            if (query.q?.trim()) {
                qb.andWhere('(c.name ILIKE :q OR c.description ILIKE :q)', {
                    q: `%${query.q.trim()}%`,
                });
            }
            const { col, dir } = this.parseSort(query.sort);
            qb.orderBy(col, dir)
                .skip((page - 1) * pageSize)
                .take(pageSize);
            const [rows, totalItems] = await qb.getManyAndCount();
            const names = await this.userNameMap(m, rows.flatMap((c) => [c.createdBy, c.archivedBy]));
            return {
                items: rows.map((c) => this.toDto(c, names)),
                page,
                pageSize,
                totalItems,
                totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
            };
        });
    }
    async get(id) {
        const dto = await this.tenantDb.runInTenant(async (m) => {
            const cohort = await m.getRepository(cohort_entity_1.Cohort).findOne({ where: { id } });
            if (!cohort)
                return null;
            const names = await this.userNameMap(m, [cohort.createdBy, cohort.archivedBy]);
            return this.toDto(cohort, names);
        });
        if (!dto)
            throw this.notFound();
        return dto;
    }
    async listMembers(id) {
        return this.tenantDb.runInTenant(async (m) => {
            const cohort = await m.getRepository(cohort_entity_1.Cohort).findOne({ where: { id } });
            if (!cohort)
                throw this.notFound();
            const members = await m
                .getRepository(cohort_member_entity_1.CohortMember)
                .find({ where: { cohortId: id } });
            if (members.length === 0)
                return { items: [] };
            const memberUserIds = members.map((cm) => cm.userId);
            const users = await m.getRepository(user_entity_1.User).find({
                where: { id: (0, typeorm_1.In)(memberUserIds) },
                select: { id: true, name: true, email: true, status: true, departmentId: true },
            });
            const userById = new Map(users.map((u) => [u.id, u]));
            const deptIds = [...new Set(users.map((u) => u.departmentId).filter((x) => !!x))];
            const depts = deptIds.length
                ? await m.getRepository(department_entity_1.Department).find({ where: { id: (0, typeorm_1.In)(deptIds) }, select: { id: true, name: true } })
                : [];
            const deptById = new Map(depts.map((d) => [d.id, d.name]));
            const roleRows = await m
                .getRepository(user_role_entity_1.UserRole)
                .find({ where: { userId: (0, typeorm_1.In)(memberUserIds) }, select: { userId: true, role: true } });
            const rolesByUser = new Map();
            for (const r of roleRows) {
                const list = rolesByUser.get(r.userId) ?? [];
                list.push(r.role);
                rolesByUser.set(r.userId, list);
            }
            const addedByNames = await this.userNameMap(m, members.map((cm) => cm.addedBy));
            const items = members
                .map((cm) => {
                const u = userById.get(cm.userId);
                return {
                    id: cm.userId,
                    name: u?.name ?? '',
                    email: u?.email ?? '',
                    status: u?.status ?? '',
                    department: u?.departmentId && deptById.has(u.departmentId)
                        ? { id: u.departmentId, name: deptById.get(u.departmentId) ?? '' }
                        : null,
                    roles: (rolesByUser.get(cm.userId) ?? []).filter((x) => ['tenant_admin', 'manager', 'instructor', 'learner'].includes(x)),
                    addedAt: cm.addedAt.toISOString(),
                    addedBy: addedByNames.has(cm.addedBy)
                        ? { id: cm.addedBy, name: addedByNames.get(cm.addedBy) ?? '' }
                        : null,
                };
            })
                .sort((a, b) => a.name.localeCompare(b.name));
            return { items };
        });
    }
    async create(dto) {
        const adminId = (0, async_context_1.getContext)().userId;
        const id = await this.tenantDb.runInTenant(async (m) => {
            await this.assertNameFree(m, dto.name);
            const repo = m.getRepository(cohort_entity_1.Cohort);
            const saved = await repo.save(repo.create({
                name: dto.name,
                description: dto.description ?? null,
                status: 'active',
                createdBy: adminId,
            }));
            await this.audit.logWith(m, {
                action: 'cohort.created',
                category: 'cohort',
                entityType: 'cohort',
                entityId: saved.id,
                entityLabel: saved.name,
            });
            return saved.id;
        });
        return this.get(id);
    }
    async update(id, dto) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(cohort_entity_1.Cohort);
            const cohort = await repo.findOne({ where: { id } });
            if (!cohort)
                throw this.notFound();
            if (cohort.status === 'archived')
                throw this.archived();
            if (dto.name && dto.name !== cohort.name) {
                await this.assertNameFree(m, dto.name);
            }
            const patch = {};
            const changed = [];
            if (dto.name !== undefined && dto.name !== cohort.name) {
                patch.name = dto.name;
                changed.push('name');
            }
            if (dto.description !== undefined) {
                patch.description = dto.description;
                changed.push('description');
            }
            if (changed.length === 0)
                return;
            await repo.update(id, patch);
            await this.audit.logWith(m, {
                action: 'cohort.updated',
                category: 'cohort',
                entityType: 'cohort',
                entityId: id,
                entityLabel: dto.name ?? cohort.name,
                details: { changedFields: changed },
            });
        });
        return this.get(id);
    }
    async archive(id) {
        const adminId = (0, async_context_1.getContext)().userId;
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(cohort_entity_1.Cohort);
            const cohort = await repo.findOne({ where: { id } });
            if (!cohort)
                throw this.notFound();
            if (cohort.status === 'archived')
                return;
            await repo.update(id, {
                status: 'archived',
                archivedAt: new Date(),
                archivedBy: adminId,
            });
            await this.audit.logWith(m, {
                action: 'cohort.archived',
                category: 'cohort',
                entityType: 'cohort',
                entityId: id,
                entityLabel: cohort.name,
            });
        });
        return this.get(id);
    }
    async addMembers(id, dto) {
        const adminId = (0, async_context_1.getContext)().userId;
        if (!dto.userIds?.length && !dto.departmentIds?.length) {
            throw new common_1.BadRequestException({
                code: 'VALIDATION_FAILED',
                message: 'Provide at least one user or department.',
            });
        }
        const result = await this.tenantDb.runInTenant(async (m) => {
            const cohort = await m.getRepository(cohort_entity_1.Cohort).findOne({ where: { id } });
            if (!cohort)
                throw this.notFound();
            if (cohort.status === 'archived')
                throw this.archived();
            const userRepo = m.getRepository(user_entity_1.User);
            const memberRepo = m.getRepository(cohort_member_entity_1.CohortMember);
            const targets = new Set();
            let skippedDeactivated = 0;
            if (dto.userIds?.length) {
                const rows = await userRepo.find({
                    where: { id: (0, typeorm_1.In)(dto.userIds), deletedAt: (0, typeorm_1.IsNull)() },
                    select: { id: true, status: true },
                });
                for (const r of rows) {
                    if (r.status === 'deactivated')
                        skippedDeactivated++;
                    else
                        targets.add(r.id);
                }
            }
            if (dto.departmentIds?.length) {
                const rows = await userRepo.find({
                    where: {
                        departmentId: (0, typeorm_1.In)(dto.departmentIds),
                        deletedAt: (0, typeorm_1.IsNull)(),
                        status: (0, typeorm_1.In)(['active', 'locked', 'pending_invite']),
                    },
                    select: { id: true },
                });
                for (const r of rows)
                    targets.add(r.id);
            }
            const targetIds = [...targets];
            let added = 0;
            let alreadyMembers = 0;
            if (targetIds.length > 0) {
                const existing = await memberRepo.find({
                    where: { cohortId: id, userId: (0, typeorm_1.In)(targetIds) },
                    select: { userId: true },
                });
                const existingIds = new Set(existing.map((e) => e.userId));
                const toAdd = targetIds.filter((uid) => !existingIds.has(uid));
                alreadyMembers = targetIds.length - toAdd.length;
                if (toAdd.length > 0) {
                    const saved = await memberRepo.save(toAdd.map((userId) => memberRepo.create({ cohortId: id, userId, addedBy: adminId })));
                    added = saved.length;
                    for (const row of saved) {
                        await this.audit.logWith(m, {
                            action: 'cohort.member_added',
                            category: 'cohort',
                            entityType: 'cohort_member',
                            entityId: row.id,
                            details: { cohortId: id, userId: row.userId },
                        });
                    }
                }
            }
            await this.recomputeMemberCount(m, id);
            return { added, alreadyMembers, skippedDeactivated };
        });
        return { cohort: await this.get(id), ...result };
    }
    async removeMember(id, userId) {
        await this.tenantDb.runInTenant(async (m) => {
            const cohort = await m.getRepository(cohort_entity_1.Cohort).findOne({ where: { id } });
            if (!cohort)
                throw this.notFound();
            if (cohort.status === 'archived')
                throw this.archived();
            const del = await m.getRepository(cohort_member_entity_1.CohortMember).delete({ cohortId: id, userId });
            if (!del.affected) {
                throw new common_1.NotFoundException({
                    code: 'COHORT_MEMBER_NOT_FOUND',
                    message: 'This user is not a member of the cohort.',
                });
            }
            await this.recomputeMemberCount(m, id);
            await this.audit.logWith(m, {
                action: 'cohort.member_removed',
                category: 'cohort',
                entityType: 'cohort_member',
                entityId: id,
                details: { cohortId: id, userId },
            });
        });
    }
    async recomputeMemberCount(m, cohortId) {
        const memberCount = await m.getRepository(cohort_member_entity_1.CohortMember).count({ where: { cohortId } });
        await m.getRepository(cohort_entity_1.Cohort).update(cohortId, { memberCount });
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
    async assertNameFree(m, name) {
        const clash = await m
            .getRepository(cohort_entity_1.Cohort)
            .createQueryBuilder('c')
            .where('c.name = :name', { name })
            .andWhere("c.status = 'active'")
            .getCount();
        if (clash > 0) {
            throw new common_1.ConflictException({
                code: 'COHORT_NAME_TAKEN',
                message: 'An active cohort with this name already exists.',
            });
        }
    }
    toDto(c, names) {
        return {
            id: c.id,
            name: c.name,
            description: c.description,
            status: c.status,
            memberCount: Number(c.memberCount),
            createdBy: { id: c.createdBy, name: names.get(c.createdBy) ?? '' },
            archivedBy: c.archivedBy
                ? { id: c.archivedBy, name: names.get(c.archivedBy) ?? '' }
                : null,
            archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
            createdAt: c.createdAt.toISOString(),
            updatedAt: c.updatedAt.toISOString(),
        };
    }
    parseSort(sort) {
        const [f, d] = (sort ?? 'name:asc').split(':');
        const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
        return { col: SORT_MAP[f] ?? 'c.name', dir };
    }
    notFound() {
        return new common_1.NotFoundException({ code: 'COHORT_NOT_FOUND', message: 'Cohort not found.' });
    }
    archived() {
        return new common_1.ConflictException({ code: 'COHORT_ARCHIVED', message: 'This cohort is archived.' });
    }
};
exports.CohortsService = CohortsService;
exports.CohortsService = CohortsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService])
], CohortsService);
//# sourceMappingURL=cohorts.service.js.map