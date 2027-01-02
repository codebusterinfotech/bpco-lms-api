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
exports.DepartmentsService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const department_entity_1 = require("../../../entities/tenant/department.entity");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const audit_service_1 = require("../../../common/services/audit.service");
const SORT_MAP = {
    name: 'd.name',
    userCount: 'user_count',
    createdAt: 'd.createdAt',
};
const LIVE_USER_COUNT = (alias) => `(SELECT COUNT(*)::int FROM users u WHERE u.department_id = ${alias}.id AND u.deleted_at IS NULL AND u.status <> 'deactivated')`;
let DepartmentsService = class DepartmentsService {
    tenantDb;
    audit;
    constructor(tenantDb, audit) {
        this.tenantDb = tenantDb;
        this.audit = audit;
    }
    async list(q, sort) {
        const { col, dir } = this.parseSort(sort);
        const items = await this.tenantDb.runInTenant(async (m) => {
            const qb = m.getRepository(department_entity_1.Department).createQueryBuilder('d');
            if (q && q.trim()) {
                qb.where('(d.name ILIKE :q OR d.shortCode ILIKE :q OR d.description ILIKE :q)', { q: `%${q.trim()}%` });
            }
            qb.addSelect(LIVE_USER_COUNT('d'), 'user_count');
            const { entities: rows, raw } = await qb.orderBy(col, dir).getRawAndEntities();
            const counts = new Map(raw.map((r) => [r.d_id, Number(r.user_count)]));
            const names = await this.headNameMap(m, rows.map((d) => d.departmentHeadId));
            return rows.map((d) => this.toDto(d, names, counts.get(d.id) ?? 0));
        });
        return { items };
    }
    async get(id) {
        const dto = await this.tenantDb.runInTenant(async (m) => {
            const dept = await m.getRepository(department_entity_1.Department).findOne({ where: { id } });
            if (!dept)
                return null;
            const names = await this.headNameMap(m, [dept.departmentHeadId]);
            const [{ n }] = await m.query(`SELECT COUNT(*)::int n FROM users WHERE department_id = $1 AND deleted_at IS NULL AND status <> 'deactivated'`, [id]);
            return this.toDto(dept, names, Number(n));
        });
        if (!dto)
            throw this.notFound();
        return dto;
    }
    async create(dto) {
        const id = await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(department_entity_1.Department);
            const dupe = await repo.findOne({ where: { name: dto.name } });
            if (dupe)
                throw this.nameTaken();
            if (dto.departmentHeadId)
                await this.assertHeadValid(m, dto.departmentHeadId);
            const dept = repo.create({
                name: dto.name,
                shortCode: dto.shortCode ?? null,
                description: dto.description ?? null,
                departmentHeadId: dto.departmentHeadId ?? null,
            });
            const saved = await repo.save(dept);
            await this.audit.logWith(m, {
                action: 'department.created',
                category: 'department',
                entityType: 'department',
                entityId: saved.id,
                entityLabel: saved.name,
                details: { name: saved.name },
            });
            return saved.id;
        });
        return this.get(id);
    }
    async update(id, dto) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(department_entity_1.Department);
            const dept = await repo.findOne({ where: { id } });
            if (!dept)
                throw this.notFound();
            if (dto.name && dto.name !== dept.name) {
                const dupe = await repo.findOne({ where: { name: dto.name, id: (0, typeorm_1.Not)(id) } });
                if (dupe)
                    throw this.nameTaken();
            }
            if (dto.departmentHeadId)
                await this.assertHeadValid(m, dto.departmentHeadId);
            const changed = [];
            const patch = {};
            if (dto.name !== undefined && dto.name !== dept.name) {
                patch.name = dto.name;
                changed.push('name');
            }
            if (dto.shortCode !== undefined) {
                patch.shortCode = dto.shortCode;
                changed.push('shortCode');
            }
            if (dto.description !== undefined) {
                patch.description = dto.description;
                changed.push('description');
            }
            if (dto.departmentHeadId !== undefined) {
                patch.departmentHeadId = dto.departmentHeadId;
                changed.push('departmentHeadId');
            }
            if (changed.length === 0)
                return;
            await repo.update(id, patch);
            await this.audit.logWith(m, {
                action: 'department.updated',
                category: 'department',
                entityType: 'department',
                entityId: id,
                entityLabel: dto.name ?? dept.name,
                details: { changedFields: changed },
            });
        });
        return this.get(id);
    }
    async remove(id, moveTo) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(department_entity_1.Department);
            const dept = await repo.findOne({ where: { id } });
            if (!dept)
                throw this.notFound();
            const [{ n: people }] = await m.query(`SELECT COUNT(*)::int n FROM users WHERE department_id = $1`, [id]);
            let target = null;
            if (people > 0 || (moveTo && moveTo !== 'none')) {
                if (!moveTo) {
                    throw new common_1.ConflictException({
                        code: 'department_has_people',
                        message: `${people} ${people === 1 ? 'person is' : 'people are'} in this department. Choose where to move them first.`,
                        details: { people },
                    });
                }
                if (moveTo !== 'none') {
                    target = moveTo !== id && /^[0-9a-f-]{36}$/i.test(moveTo) ? await repo.findOne({ where: { id: moveTo } }) : null;
                    if (!target) {
                        throw new common_1.BadRequestException({
                            code: 'department_move_target_invalid',
                            message: 'Choose another active department, or No department.',
                        });
                    }
                }
            }
            if (people > 0) {
                await m.query(`UPDATE users SET department_id = $2, updated_at = now() WHERE department_id = $1`, [id, target?.id ?? null]);
            }
            await repo.update(id, { departmentHeadId: null });
            await repo.softDelete(id);
            await this.audit.logWith(m, {
                action: 'department.deleted',
                category: 'department',
                entityType: 'department',
                entityId: id,
                entityLabel: dept.name,
                details: { name: dept.name, moved: people, moved_to: target?.name ?? null },
            });
        });
    }
    async assertHeadValid(m, headId) {
        const head = await m.getRepository(user_entity_1.User).findOne({
            where: { id: headId, deletedAt: (0, typeorm_1.IsNull)() },
        });
        if (!head || head.status === 'deactivated') {
            throw new common_1.BadRequestException({
                code: 'DEPARTMENT_HEAD_INVALID',
                message: 'The selected department head is not a valid active user.',
            });
        }
    }
    async headNameMap(m, ids) {
        const unique = [...new Set(ids.filter((x) => !!x))];
        if (unique.length === 0)
            return new Map();
        const users = await m
            .getRepository(user_entity_1.User)
            .find({ where: { id: (0, typeorm_1.In)(unique) }, select: { id: true, name: true } });
        return new Map(users.map((u) => [u.id, u.name]));
    }
    toDto(d, names, userCount) {
        return {
            id: d.id,
            name: d.name,
            shortCode: d.shortCode,
            description: d.description,
            departmentHead: d.departmentHeadId
                ? { id: d.departmentHeadId, name: names.get(d.departmentHeadId) ?? '' }
                : null,
            userCount,
            createdAt: d.createdAt.toISOString(),
            updatedAt: d.updatedAt.toISOString(),
        };
    }
    parseSort(sort) {
        const [f, d] = (sort ?? 'name:asc').split(':');
        const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
        return { col: SORT_MAP[f] ?? 'd.name', dir };
    }
    notFound() {
        return new common_1.NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
    }
    nameTaken() {
        return new common_1.ConflictException({ code: 'DEPARTMENT_NAME_TAKEN', message: 'A department with this name already exists.' });
    }
};
exports.DepartmentsService = DepartmentsService;
exports.DepartmentsService = DepartmentsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService])
], DepartmentsService);
//# sourceMappingURL=departments.service.js.map