// src/modules/workspace/workspace-control.service.ts
//
// Status and limits changes for one workspace, shared by the super admin
// endpoints (BP-1.7, BP-1.8) and the internal API for the marketing API
// (BP-2.2), so both behave the same. Every change is audited with who did it.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PAUSE_REASONS, PauseReason } from '../../common/workspace-status';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

export type SettableStatus = 'trial' | 'active' | 'grace' | 'paused' | 'suspended';
export const SETTABLE_STATUSES: SettableStatus[] = ['trial', 'active', 'grace', 'paused', 'suspended'];

export interface WorkspaceLimits {
  maxUsers: number | null;
  storageGb: number | null;
  features: Record<string, boolean>;
}

/** Who made a change: 'superadmin' or 'internal:<keyId>'. Written to the audit row. */
export type ControlActor = string;

@Injectable()
export class WorkspaceControlService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** Applies at once: the next request in that workspace sees the new status. */
  async setStatus(
    tenantId: string,
    status: SettableStatus,
    opts: { reason?: string; endsAt?: string; by: ControlActor },
  ): Promise<{ id: string; status: string }> {
    const { reason, endsAt } = opts;
    const [tenant] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT id, status FROM public.tenants WHERE id = $1 AND deleted_at IS NULL`, [tenantId]),
    );
    if (!tenant) throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
    if (status === 'paused' && reason && !PAUSE_REASONS.includes(reason as PauseReason)) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `reason must be one of ${PAUSE_REASONS.join(', ')}` });
    }
    if (status === 'suspended' && !reason?.trim()) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'A reason is required to suspend a workspace.' });
    }
    const days = (n: number) => new Date(Date.now() + n * 86_400_000);
    const ends = endsAt ? new Date(endsAt) : null;
    const patch: Record<string, unknown> = { status };
    if (status === 'trial') patch.trial_ends_at = ends ?? days(14);
    if (status === 'grace') patch.grace_ends_at = ends ?? days(3);
    if (status === 'paused') Object.assign(patch, { paused_at: new Date(), pause_reason: reason ?? 'payment_due' });
    if (status === 'suspended') Object.assign(patch, { suspended_at: new Date(), suspended_reason: reason!.trim() });
    if (status === 'active') {
      Object.assign(patch, { grace_ends_at: null, paused_at: null, pause_reason: null, suspended_at: null, suspended_reason: null });
    }
    const cols = Object.keys(patch);
    await this.tenantDb.runInSchema('public', async (m) => {
      await m.query(
        `UPDATE public.tenants SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
        [tenantId, ...cols.map((c) => patch[c])],
      );
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.status_changed', 'tenant', $1, $1, $2)`,
        [tenantId, JSON.stringify({ from: tenant.status, to: status, reason: reason ?? null, endsAt: endsAt ?? null, by: opts.by })],
      );
    });
    return { id: tenantId, status };
  }

  /** Limits and feature flags (BP-1.8). Only the fields given change; null clears a limit. */
  async setLimits(
    tenantId: string,
    dto: { maxUsers?: number | null; storageGb?: number | null; features?: Record<string, boolean> },
    by: ControlActor,
  ): Promise<{ id: string } & WorkspaceLimits> {
    const [before] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT id, max_users, storage_gb, features FROM public.tenants WHERE id = $1 AND deleted_at IS NULL`, [tenantId]),
    );
    if (!before) throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
    const next = {
      max_users: dto.maxUsers !== undefined ? dto.maxUsers : before.max_users,
      storage_gb: dto.storageGb !== undefined ? dto.storageGb : before.storage_gb,
      features: dto.features !== undefined ? dto.features : before.features,
    };
    await this.tenantDb.runInSchema('public', async (m) => {
      await m.query(
        `UPDATE public.tenants SET max_users = $2, storage_gb = $3, features = $4, updated_at = now() WHERE id = $1`,
        [tenantId, next.max_users, next.storage_gb, JSON.stringify(next.features ?? {})],
      );
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.limits_changed', 'tenant', $1, $1, $2)`,
        [
          tenantId,
          JSON.stringify({ before: { maxUsers: before.max_users, storageGb: before.storage_gb, features: before.features }, after: next, by }),
        ],
      );
    });
    return { id: tenantId, maxUsers: next.max_users, storageGb: next.storage_gb, features: next.features ?? {} };
  }
}
