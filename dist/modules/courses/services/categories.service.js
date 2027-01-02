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
exports.CategoriesService = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../../../common/services/audit.service");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const course_category_entity_1 = require("../../../entities/tenant/course-category.entity");
const course_entity_1 = require("../../../entities/tenant/course.entity");
let CategoriesService = class CategoriesService {
    tenantDb;
    audit;
    constructor(tenantDb, audit) {
        this.tenantDb = tenantDb;
        this.audit = audit;
    }
    async list() {
        const items = await this.tenantDb.runInTenant(async (m) => {
            const cats = await m.getRepository(course_category_entity_1.CourseCategory).find({
                order: { sortOrder: 'ASC', name: 'ASC' },
            });
            const counts = await this.courseCountsByCategory(m);
            return cats.map((c) => toCategoryDto(c, counts.get(c.id) ?? 0));
        });
        return { items };
    }
    async create(dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_category_entity_1.CourseCategory);
            await this.assertNameAvailable(repo, dto.name);
            const created = await repo.save(repo.create({
                name: dto.name,
                description: dto.description ?? null,
                color: dto.color ?? null,
            }));
            await this.audit.logWith(m, {
                action: 'category.created',
                category: 'course',
                entityType: 'course_category',
                entityId: created.id,
                entityLabel: created.name,
                after: { name: created.name },
            });
            return toCategoryDto(created, 0);
        });
    }
    async update(id, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_category_entity_1.CourseCategory);
            const existing = await this.getRow(repo, id);
            if (dto.name !== undefined && dto.name !== existing.name) {
                await this.assertNameAvailable(repo, dto.name);
            }
            const patch = {};
            if (dto.name !== undefined)
                patch.name = dto.name;
            if (dto.description !== undefined)
                patch.description = dto.description;
            if (dto.color !== undefined)
                patch.color = dto.color;
            if (Object.keys(patch).length > 0) {
                await repo.update({ id }, patch);
                await this.audit.logWith(m, {
                    action: 'category.updated',
                    category: 'course',
                    entityType: 'course_category',
                    entityId: id,
                    entityLabel: dto.name ?? existing.name,
                    before: { name: existing.name },
                    after: { name: dto.name ?? existing.name },
                });
            }
            const counts = await this.courseCountsByCategory(m, id);
            return toCategoryDto(await this.getRow(repo, id), counts.get(id) ?? 0);
        });
    }
    async remove(id) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_category_entity_1.CourseCategory);
            const existing = await this.getRow(repo, id);
            const courseCount = await m
                .getRepository(course_entity_1.Course)
                .count({ where: { categoryId: id } });
            if (courseCount > 0) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'category_in_use',
                        message: 'Reassign or remove courses in this category first.',
                        details: { course_count: courseCount },
                    },
                });
            }
            await repo.delete({ id });
            await this.audit.logWith(m, {
                action: 'category.deleted',
                category: 'course',
                entityType: 'course_category',
                entityId: id,
                entityLabel: existing.name,
                before: { name: existing.name },
            });
        });
    }
    async courseCountsByCategory(m, categoryId) {
        const qb = m
            .getRepository(course_entity_1.Course)
            .createQueryBuilder('co')
            .select('co.category_id', 'category_id')
            .addSelect('COUNT(*)', 'count')
            .where('co.category_id IS NOT NULL')
            .groupBy('co.category_id');
        if (categoryId)
            qb.andWhere('co.category_id = :categoryId', { categoryId });
        const rows = await qb.getRawMany();
        return new Map(rows.map((r) => [r.category_id, Number(r.count)]));
    }
    async assertNameAvailable(repo, name) {
        const clash = await repo
            .createQueryBuilder('c')
            .where('lower(c.name) = lower(:name)', { name })
            .getCount();
        if (clash > 0) {
            throw new common_1.ConflictException({
                error: {
                    code: 'category_name_taken',
                    message: 'A category with this name already exists.',
                },
            });
        }
    }
    async getRow(repo, id) {
        const row = await repo.findOne({ where: { id } });
        if (!row) {
            throw new common_1.NotFoundException({
                error: { code: 'category_not_found', message: 'Category not found.' },
            });
        }
        return row;
    }
};
exports.CategoriesService = CategoriesService;
exports.CategoriesService = CategoriesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService])
], CategoriesService);
function toCategoryDto(c, courseCount) {
    return {
        id: c.id,
        name: c.name,
        description: c.description,
        color: c.color,
        course_count: courseCount,
        created_at: new Date(c.createdAt).toISOString(),
    };
}
//# sourceMappingURL=categories.service.js.map