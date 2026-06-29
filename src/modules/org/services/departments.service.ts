// src/modules/org/departments.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, In, IsNull, Not } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Department } from '../../../entities/tenant/department.entity';
import { User } from '../../../entities/tenant/user.entity';
import { AuditService } from '../../../common/services/audit.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from '../dto/departments.dto';

export interface DepartmentDto {
  id: string;
  name: string;
  shortCode: string | null;
  description: string | null;
  departmentHead: { id: string; name: string } | null;
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

const SORT_MAP: Record<string, string> = {
  name: 'd.name',
  userCount: 'd.userCount',
  createdAt: 'd.createdAt',
};

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
  ) {}

  async list(q?: string, sort?: string): Promise<{ items: DepartmentDto[] }> {
    const { col, dir } = this.parseSort(sort);
    const items = await this.tenantDb.runInTenant(async (m) => {
      const qb = m.getRepository(Department).createQueryBuilder('d');
      if (q && q.trim()) {
        qb.where(
          '(d.name ILIKE :q OR d.shortCode ILIKE :q OR d.description ILIKE :q)',
          { q: `%${q.trim()}%` },
        );
      }
      const rows = await qb.orderBy(col, dir).getMany();
      const names = await this.headNameMap(m, rows.map((d) => d.departmentHeadId));
      return rows.map((d) => this.toDto(d, names));
    });
    return { items };
  }

  async get(id: string): Promise<DepartmentDto> {
    const dto = await this.tenantDb.runInTenant(async (m) => {
      const dept = await m.getRepository(Department).findOne({ where: { id } });
      if (!dept) return null;
      const names = await this.headNameMap(m, [dept.departmentHeadId]);
      return this.toDto(dept, names);
    });
    if (!dto) throw this.notFound();
    return dto;
  }

  async create(dto: CreateDepartmentDto): Promise<DepartmentDto> {
    const id = await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Department);
      const dupe = await repo.findOne({ where: { name: dto.name } });
      if (dupe) throw this.nameTaken();
      if (dto.departmentHeadId) await this.assertHeadValid(m, dto.departmentHeadId);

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

  async update(id: string, dto: UpdateDepartmentDto): Promise<DepartmentDto> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Department);
      const dept = await repo.findOne({ where: { id } });
      if (!dept) throw this.notFound();

      if (dto.name && dto.name !== dept.name) {
        const dupe = await repo.findOne({ where: { name: dto.name, id: Not(id) } });
        if (dupe) throw this.nameTaken();
      }
      if (dto.departmentHeadId) await this.assertHeadValid(m, dto.departmentHeadId);

      const changed: string[] = [];
      const patch: Partial<Department> = {};
      if (dto.name !== undefined && dto.name !== dept.name) { patch.name = dto.name; changed.push('name'); }
      if (dto.shortCode !== undefined) { patch.shortCode = dto.shortCode; changed.push('shortCode'); }
      if (dto.description !== undefined) { patch.description = dto.description; changed.push('description'); }
      if (dto.departmentHeadId !== undefined) { patch.departmentHeadId = dto.departmentHeadId; changed.push('departmentHeadId'); }

      if (changed.length === 0) return;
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

  // ---- helpers ----
  private async assertHeadValid(m: EntityManager, headId: string): Promise<void> {
    const head = await m.getRepository(User).findOne({
      where: { id: headId, deletedAt: IsNull() },
    });
    if (!head || head.status === 'deactivated') {
      throw new BadRequestException({
        code: 'DEPARTMENT_HEAD_INVALID',
        message: 'The selected department head is not a valid active user.',
      });
    }
  }

  private async headNameMap(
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

  private toDto(d: Department, names: Map<string, string>): DepartmentDto {
    return {
      id: d.id,
      name: d.name,
      shortCode: d.shortCode,
      description: d.description,
      departmentHead: d.departmentHeadId
        ? { id: d.departmentHeadId, name: names.get(d.departmentHeadId) ?? '' }
        : null,
      userCount: Number(d.userCount),
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    };
  }

  private parseSort(sort?: string): { col: string; dir: 'ASC' | 'DESC' } {
    const [f, d] = (sort ?? 'name:asc').split(':');
    const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    return { col: SORT_MAP[f] ?? 'd.name', dir };
  }

  private notFound() {
    return new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
  }
  private nameTaken() {
    return new ConflictException({ code: 'DEPARTMENT_NAME_TAKEN', message: 'A department with this name already exists.' });
  }
}
