// src/modules/org/cohorts.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Cohort } from '../../entities/tenant/cohort.entity';
import { AuditService } from '../../common/services/audit.service';
import {
  AddCohortMembersDto,
  CreateCohortDto,
  UpdateCohortDto,
} from './dto/cohorts.dto';

export interface CohortDto {
  id: string;
  name: string;
  description: string | null;
  status: 'active' | 'archived';
  memberCount: number;
  createdBy: { id: string; name: string };
  archivedBy: { id: string; name: string } | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CohortMemberDto {
  id: string;
  name: string;
  email: string;
  status: string;
  department: { id: string; name: string } | null;
  roles: string[];
  addedAt: string;
  addedBy: { id: string; name: string } | null;
}

interface MemberRow {
  id: string;
  name: string;
  email: string;
  status: string;
  dept_id: string | null;
  dept_name: string | null;
  roles: string[] | null;
  added_at: Date;
  ab_id: string | null;
  ab_name: string | null;
}

interface CohortRow {
  id: string;
  name: string;
  description: string | null;
  status: 'active' | 'archived';
  member_count: number;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
  cb_id: string;
  cb_name: string | null;
  ab_id: string | null;
  ab_name: string | null;
}

const SELECT = `
  SELECT c.id, c.name, c.description, c.status, c.member_count, c.created_at, c.updated_at, c.archived_at,
         cb.id AS cb_id, cb.name AS cb_name, ab.id AS ab_id, ab.name AS ab_name
  FROM cohorts c
  LEFT JOIN users cb ON cb.id = c.created_by
  LEFT JOIN users ab ON ab.id = c.archived_by`;

@Injectable()
export class CohortsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
  ) {}

  async list(query: {
    page?: number;
    pageSize?: number;
    sort?: string;
    q?: string;
    status?: string;
  }): Promise<{
    items: CohortDto[];
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  }> {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25));
    const order = this.parseSort(query.sort);
    const status = query.status ?? 'active';

    return this.tenantDb.runInTenant(async (m) => {
      const params: unknown[] = [];
      const conds: string[] = [];
      if (status !== 'all') {
        params.push(status);
        conds.push(`c.status = $${params.length}`);
      }
      if (query.q?.trim()) {
        params.push(`%${query.q.trim()}%`);
        conds.push(`(c.name ILIKE $${params.length} OR c.description ILIKE $${params.length})`);
      }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

      const countRows = await m.query(
        `SELECT COUNT(*)::int AS n FROM cohorts c ${where}`,
        params,
      );
      const totalItems: number = countRows[0].n;

      params.push(pageSize, (page - 1) * pageSize);
      const rows: CohortRow[] = await m.query(
        `${SELECT} ${where} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        items: rows.map((r) => this.rowToDto(r)),
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      };
    });
  }

  async get(id: string): Promise<CohortDto> {
    const dto = await this.tenantDb.runInTenant(async (m) => {
      const rows: CohortRow[] = await m.query(`${SELECT} WHERE c.id = $1`, [id]);
      return rows[0] ? this.rowToDto(rows[0]) : null;
    });
    if (!dto) throw this.notFound();
    return dto;
  }

  /** Current member list for a cohort (with user + dept + roles + who added). */
  async listMembers(id: string): Promise<{ items: CohortMemberDto[] }> {
    return this.tenantDb.runInTenant(async (m) => {
      const cohort = await m.getRepository(Cohort).findOne({ where: { id } });
      if (!cohort) throw this.notFound();
      const rows = await m.query(
        `SELECT u.id, u.name, u.email, u.status,
                d.id AS dept_id, d.name AS dept_name,
                (SELECT array_agg(role) FROM user_roles ur WHERE ur.user_id = u.id) AS roles,
                cm.added_at, ab.id AS ab_id, ab.name AS ab_name
         FROM cohort_members cm
         JOIN users u ON u.id = cm.user_id
         LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN users ab ON ab.id = cm.added_by
         WHERE cm.cohort_id = $1
         ORDER BY u.name ASC`,
        [id],
      );
      const items: CohortMemberDto[] = (rows as MemberRow[]).map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        status: r.status,
        department: r.dept_id ? { id: r.dept_id, name: r.dept_name ?? '' } : null,
        roles: (r.roles ?? []).filter((x) =>
          ['tenant_admin', 'instructor', 'learner'].includes(x),
        ),
        addedAt: r.added_at.toISOString(),
        addedBy: r.ab_id ? { id: r.ab_id, name: r.ab_name ?? '' } : null,
      }));
      return { items };
    });
  }

  async create(dto: CreateCohortDto): Promise<CohortDto> {
    const adminId = getContext().userId!;
    const id = await this.tenantDb.runInTenant(async (m) => {
      await this.assertNameFree(m, dto.name);
      const repo = m.getRepository(Cohort);
      const saved = await repo.save(
        repo.create({
          name: dto.name,
          description: dto.description ?? null,
          status: 'active',
          createdBy: adminId,
        }),
      );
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

  async update(id: string, dto: UpdateCohortDto): Promise<CohortDto> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Cohort);
      const cohort = await repo.findOne({ where: { id } });
      if (!cohort) throw this.notFound();
      if (cohort.status === 'archived') throw this.archived();

      if (dto.name && dto.name !== cohort.name) {
        await this.assertNameFree(m, dto.name);
      }
      const patch: Partial<Cohort> = {};
      const changed: string[] = [];
      if (dto.name !== undefined && dto.name !== cohort.name) { patch.name = dto.name; changed.push('name'); }
      if (dto.description !== undefined) { patch.description = dto.description; changed.push('description'); }
      if (changed.length === 0) return;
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

  async archive(id: string): Promise<CohortDto> {
    const adminId = getContext().userId!;
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Cohort);
      const cohort = await repo.findOne({ where: { id } });
      if (!cohort) throw this.notFound();
      if (cohort.status === 'archived') return; // idempotent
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

  async addMembers(
    id: string,
    dto: AddCohortMembersDto,
  ): Promise<{
    cohort: CohortDto;
    added: number;
    alreadyMembers: number;
    skippedDeactivated: number;
  }> {
    const adminId = getContext().userId!;
    if (!dto.userIds?.length && !dto.departmentIds?.length) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Provide at least one user or department.',
      });
    }

    const result = await this.tenantDb.runInTenant(async (m) => {
      const cohort = await m.getRepository(Cohort).findOne({ where: { id } });
      if (!cohort) throw this.notFound();
      if (cohort.status === 'archived') throw this.archived();

      // Resolve target users.
      const targets = new Set<string>();
      let skippedDeactivated = 0;
      if (dto.userIds?.length) {
        const rows = await m.query(
          `SELECT id, status FROM users WHERE id = ANY($1) AND deleted_at IS NULL`,
          [dto.userIds],
        );
        for (const r of rows as { id: string; status: string }[]) {
          if (r.status === 'deactivated') skippedDeactivated++;
          else targets.add(r.id);
        }
      }
      if (dto.departmentIds?.length) {
        const rows = await m.query(
          `SELECT id FROM users
           WHERE department_id = ANY($1) AND deleted_at IS NULL
             AND status IN ('active','locked','pending_invite')`,
          [dto.departmentIds],
        );
        for (const r of rows as { id: string }[]) targets.add(r.id);
      }

      const targetIds = [...targets];
      let added = 0;
      let alreadyMembers = 0;
      const addedRows: { id: string; userId: string }[] = [];
      for (const userId of targetIds) {
        const ins = await m.query(
          `INSERT INTO cohort_members (cohort_id, user_id, added_by)
           VALUES ($1, $2, $3)
           ON CONFLICT (cohort_id, user_id) DO NOTHING
           RETURNING id`,
          [id, userId, adminId],
        );
        if (ins.length > 0) {
          added++;
          addedRows.push({ id: ins[0].id, userId });
        } else {
          alreadyMembers++;
        }
      }

      // Recompute member_count from source of truth.
      await m.query(
        `UPDATE cohorts SET member_count = (SELECT COUNT(*) FROM cohort_members WHERE cohort_id = $1) WHERE id = $1`,
        [id],
      );

      for (const row of addedRows) {
        await this.audit.logWith(m, {
          action: 'cohort.member_added',
          category: 'cohort',
          entityType: 'cohort_member',
          entityId: row.id,
          details: { cohortId: id, userId: row.userId },
        });
      }
      return { added, alreadyMembers, skippedDeactivated };
    });

    return { cohort: await this.get(id), ...result };
  }

  async removeMember(id: string, userId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const cohort = await m.getRepository(Cohort).findOne({ where: { id } });
      if (!cohort) throw this.notFound();
      if (cohort.status === 'archived') throw this.archived();

      const del = await m.query(
        `DELETE FROM cohort_members WHERE cohort_id = $1 AND user_id = $2 RETURNING id`,
        [id, userId],
      );
      if (del.length === 0) {
        throw new NotFoundException({
          code: 'COHORT_MEMBER_NOT_FOUND',
          message: 'This user is not a member of the cohort.',
        });
      }
      await m.query(
        `UPDATE cohorts SET member_count = (SELECT COUNT(*) FROM cohort_members WHERE cohort_id = $1) WHERE id = $1`,
        [id],
      );
      await this.audit.logWith(m, {
        action: 'cohort.member_removed',
        category: 'cohort',
        entityType: 'cohort_member',
        entityId: id,
        details: { cohortId: id, userId },
      });
    });
  }

  // ---- helpers ----
  private async assertNameFree(m: EntityManager, name: string): Promise<void> {
    const rows = await m.query(
      `SELECT 1 FROM cohorts WHERE name = $1 AND status = 'active' LIMIT 1`,
      [name],
    );
    if (rows.length > 0) {
      throw new ConflictException({
        code: 'COHORT_NAME_TAKEN',
        message: 'An active cohort with this name already exists.',
      });
    }
  }

  private rowToDto(r: CohortRow): CohortDto {
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      status: r.status,
      memberCount: Number(r.member_count),
      createdBy: { id: r.cb_id, name: r.cb_name ?? '' },
      archivedBy: r.ab_id ? { id: r.ab_id, name: r.ab_name ?? '' } : null,
      archivedAt: r.archived_at ? r.archived_at.toISOString() : null,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  private parseSort(sort?: string): string {
    const [f, d] = (sort ?? 'name:asc').split(':');
    const dir = d?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const map: Record<string, string> = {
      name: 'c.name',
      memberCount: 'c.member_count',
      createdAt: 'c.created_at',
      archivedAt: 'c.archived_at',
    };
    return `${map[f] ?? 'c.name'} ${dir}`;
  }

  private notFound() {
    return new NotFoundException({ code: 'COHORT_NOT_FOUND', message: 'Cohort not found.' });
  }
  private archived() {
    return new ConflictException({ code: 'COHORT_ARCHIVED', message: 'This cohort is archived.' });
  }
}
