// src/common/services/audit.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { isIP } from 'net';
import { EntityManager } from 'typeorm';
import { getContext } from '../context/async-context';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

/** audit_logs.category CHECK-allowed values used by Modules 2 and 3. */
export type AuditCategory =
  | 'user'
  | 'department'
  | 'cohort'
  | 'course'
  | 'module'
  | 'lesson'
  | 'quiz'
  | 'certificate';

export interface AuditEntry {
  action: string; // e.g. 'user.invited'
  category: AuditCategory;
  entityType?: string; // 'user' | 'department' | 'cohort' | 'cohort_member'
  entityId?: string | null;
  entityLabel?: string | null;
  before?: unknown;
  after?: unknown;
  details?: Record<string, unknown>;
  actorLabel?: string | null;
}

/**
 * Writes tenant audit_logs (Module 1 impl-notes §10 pattern). Fire-and-forget:
 * never let an audit failure break the main flow. Two modes — best-effort
 * standalone (`log`) and inside an existing transaction (`logWith`).
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.tenantDb.runInTenant((m) => this.insert(m, entry));
    } catch (err) {
      this.logger.error(`audit write failed: ${(err as Error).message}`);
    }
  }

  /** Insert within a caller-provided transaction (atomic with the main op). */
  async logWith(manager: EntityManager, entry: AuditEntry): Promise<void> {
    try {
      await this.insert(manager, entry);
    } catch (err) {
      this.logger.error(`audit write failed: ${(err as Error).message}`);
    }
  }

  private async insert(manager: EntityManager, e: AuditEntry): Promise<void> {
    const ctx = getContext();
    await manager.query(
      `INSERT INTO audit_logs
         (user_id, actor_label, action, category, entity_type, entity_id, entity_label, before_value, after_value, details, ip_address, user_agent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        ctx.userId ?? null,
        e.actorLabel ?? null,
        e.action,
        e.category,
        e.entityType ?? null,
        e.entityId ?? null,
        e.entityLabel ?? null,
        e.before ? JSON.stringify(e.before) : null,
        e.after ? JSON.stringify(e.after) : null,
        e.details ? JSON.stringify(e.details) : null,
        // The column is INET: a bad value would abort the caller's transaction, so it is checked here.
        ctx.ip && isIP(ctx.ip) ? ctx.ip : null,
        ctx.userAgent?.slice(0, 500) ?? null,
      ],
    );
  }
}
