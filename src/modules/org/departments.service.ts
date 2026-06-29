// src/modules/org/departments.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, IsNull, Not } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Department } from '../../entities/tenant/department.entity';
import { User } from '../../entities/tenant/user.entity';
import { AuditService } from '../../common/services/audit.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from './dto/departments.dto';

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

interface DeptRow {
  id: string;
  name: string;
  short_code: string | null;
  description: string | null;
  user_count: number;
  created_at: Date;
  updated_at: Date;
  head_id: string | null;
  head_name: string | null;
}

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
  ) {}

  async list(q?: string, sort?: string): Promise<{ items: DepartmentDto[] }> {
    const order = this.parseSort(sort);
    const items = await this.tenantDb.runInTenant(async (m) => {
      const params: unknown[] = [];
      let where = '';
      if (q && q.trim()) {
        params.push(`%${q.trim()}%`);
        where = `WHERE d.name ILIKE $1 OR d.short_code ILIKE $1 OR d.description ILIKE $1`;
      }
      const rows: DeptRow[] = await m.query(
        `SELECT d.id, d.name, d.short_code, d.description, d.user_count, d.created_at, d.updated_at,
                h.id AS head_id, h.name AS head_name
         FROM departments d
         LEFT JOIN users h ON h.id = d.department_head_id
         ${where}
         ORDER BY ${order}`,
        params,
      );
      return rows.map((r) => this.rowToDto(r));
    });
    return { items };
  }

  async get(id: string): Promise<DepartmentDto> {
    const dto = await this.tenantDb.runInTenant(async (m) => {
      const rows: DeptRow[] = await m.query(
        `SELECT d.id, d.name, d.short_code, d.description, d.user_count, d.created_at, d.updated_at,
                h.id AS head_id, h.name AS head_name
         FROM departments d LEFT JOIN users h ON h.id = d.department_head_id
         WHERE d.id = $1`,
        [id],
      );
      return rows[0] ? this.rowToDto(rows[0]) : null;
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

  private rowToDto(r: DeptRow): DepartmentDto {
    return {
      id: r.id,
      name: r.name,
      shortCode: r.short_code,
      description: r.description,
      departmentHead: r.head_id ? { id: r.head_id, name: r.head_name ?? '' } : null,
      userCount: Number(r.user_count),
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  private parseSort(sort?: string): string {
    const [fieldRaw, dirRaw] = (sort ?? 'name:asc').split(':');
    const dir = dirRaw?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const map: Record<string, string> = {
      name: 'd.name',
      userCount: 'd.user_count',
      createdAt: 'd.created_at',
    };
    return `${map[fieldRaw] ?? 'd.name'} ${dir}`;
  }

  private notFound() {
    return new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found.' });
  }
  private nameTaken() {
    return new ConflictException({ code: 'DEPARTMENT_NAME_TAKEN', message: 'A department with this name already exists.' });
  }
}
