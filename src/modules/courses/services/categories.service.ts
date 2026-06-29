// src/modules/courses/categories/categories.service.ts
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../../../common/services/audit.service';
import { CreateCategoryDto, UpdateCategoryDto } from '../dto/category.dto';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { CourseCategory } from '../../../entities/tenant/course-category.entity';
import { Course } from '../../../entities/tenant/course.entity';

export interface CategoryDto {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  course_count: number;
  created_at: string;
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<{ items: CategoryDto[] }> {
    const items = await this.tenantDb.runInTenant(async (m) => {
      const cats = await m.getRepository(CourseCategory).find({
        order: { sortOrder: 'ASC', name: 'ASC' },
      });
      const counts = await this.courseCountsByCategory(m);
      return cats.map((c) => toCategoryDto(c, counts.get(c.id) ?? 0));
    });
    return { items };
  }

  async create(dto: CreateCategoryDto): Promise<CategoryDto> {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseCategory);
      await this.assertNameAvailable(repo, dto.name);
      const created = await repo.save(
        repo.create({
          name: dto.name,
          description: dto.description ?? null,
          color: dto.color ?? null,
        }),
      );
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

  async update(id: string, dto: UpdateCategoryDto): Promise<CategoryDto> {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseCategory);
      const existing = await this.getRow(repo, id);
      if (dto.name !== undefined && dto.name !== existing.name) {
        await this.assertNameAvailable(repo, dto.name);
      }
      const patch: Partial<CourseCategory> = {};
      if (dto.name !== undefined) patch.name = dto.name;
      if (dto.description !== undefined) patch.description = dto.description;
      if (dto.color !== undefined) patch.color = dto.color;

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

  async remove(id: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseCategory);
      const existing = await this.getRow(repo, id);
      const courseCount = await m
        .getRepository(Course)
        .count({ where: { categoryId: id } });
      if (courseCount > 0) {
        throw new ConflictException({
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

  // ---- helpers --------------------------------------------------------------

  /** course_count per category via a grouped aggregate (optionally for one id). */
  private async courseCountsByCategory(
    m: EntityManager,
    categoryId?: string,
  ): Promise<Map<string, number>> {
    const qb = m
      .getRepository(Course)
      .createQueryBuilder('co')
      .select('co.category_id', 'category_id')
      .addSelect('COUNT(*)', 'count')
      .where('co.category_id IS NOT NULL')
      .groupBy('co.category_id');
    if (categoryId) qb.andWhere('co.category_id = :categoryId', { categoryId });
    const rows = await qb.getRawMany<{ category_id: string; count: string }>();
    return new Map(rows.map((r) => [r.category_id, Number(r.count)]));
  }

  private async assertNameAvailable(
    repo: Repository<CourseCategory>,
    name: string,
  ): Promise<void> {
    const clash = await repo
      .createQueryBuilder('c')
      .where('lower(c.name) = lower(:name)', { name })
      .getCount();
    if (clash > 0) {
      throw new ConflictException({
        error: {
          code: 'category_name_taken',
          message: 'A category with this name already exists.',
        },
      });
    }
  }

  private async getRow(
    repo: Repository<CourseCategory>,
    id: string,
  ): Promise<CourseCategory> {
    const row = await repo.findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException({
        error: { code: 'category_not_found', message: 'Category not found.' },
      });
    }
    return row;
  }
}

function toCategoryDto(c: CourseCategory, courseCount: number): CategoryDto {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    color: c.color,
    course_count: courseCount,
    created_at: new Date(c.createdAt).toISOString(),
  };
}
