// src/modules/audit/audit-logs.service.ts
import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AuditLogsQueryDto } from './audit-logs.dto';

const SECRET = /password|secret|token|api.?key|hash/i;

/** Never hand a secret to the page, even if a caller once saved one in the JSON. */
export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SECRET.test(k) ? '••••••' : maskSecrets(v)]),
  );
}

/** Read side of the workspace's audit_logs (written by common/services/audit.service.ts). */
@Injectable()
export class AuditLogsService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async list(query: AuditLogsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.page_size ?? 50;
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: (n: number) => string, value: unknown) => {
      params.push(value);
      where.push(sql(params.length));
    };
    if (query.category) add((n) => `a.category = $${n}`, query.category);
    if (query.from) add((n) => `a.created_at >= $${n}::date`, query.from);
    if (query.to) add((n) => `a.created_at < $${n}::date + 1`, query.to);
    if (query.q?.trim()) {
      add(
        (n) => `(a.action ILIKE $${n} OR a.entity_label ILIKE $${n} OR COALESCE(a.actor_label, u.name) ILIKE $${n})`,
        `%${query.q.trim().replace(/[\\%_]/g, '\\$&')}%`,
      );
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const from = `FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ${clause}`;

    return this.tenantDb.runInTenant(async (m) => {
      const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, params);
      const rows = await m.query(
        `SELECT a.id, a.action, a.category, a.entity_type, a.entity_id, a.entity_label,
                a.before_value, a.after_value, a.details, a.ip_address, a.user_agent, a.created_at,
                COALESCE(a.actor_label, u.name) AS actor
           ${from}
          ORDER BY a.created_at DESC, a.id
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      return {
        data: rows.map((r: Record<string, unknown>) => ({
          ...r,
          before_value: maskSecrets(r.before_value),
          after_value: maskSecrets(r.after_value),
          details: maskSecrets(r.details),
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }
}
