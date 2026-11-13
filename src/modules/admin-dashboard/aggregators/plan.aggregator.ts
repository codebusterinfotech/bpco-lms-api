// src/modules/admin-dashboard/aggregators/plan.aggregator.ts
import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { WORKSPACE_STORAGE_SQL } from '../../courses/services/course-storage';
import { USERS_HOLDING_A_PLACE_SQL } from '../../workspace/workspace-limits.service';
import { effectiveStatus } from '../../../common/workspace-status';
import type { PlanPayload, PlanState } from '../dashboard.types';

const GB = 1024 ** 3;

/**
 * LF49 "Plan and usage" (owner): plan name, trial or grace end, and users and storage
 * against the workspace limits. Same counts as the limits themselves (deactivated users
 * hold no place; storage = LF22 count). The LMS has no renewal date: billing lives in
 * the customer portal, so a paid workspace shows its plan without a date.
 */
@Injectable()
export class PlanAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(subdomain: string): Promise<PlanPayload> {
    return this.tenantDb.runInTenant(async (m) => {
      const [t] = await m.query(
        `SELECT t.status, t.expires_at, t.trial_ends_at, t.grace_ends_at, t.max_users, t.storage_gb, p.name AS plan_name
           FROM public.tenants t LEFT JOIN public.plans p ON p.id = t.plan_id
          WHERE t.subdomain = $1`,
        [subdomain],
      );
      const [users] = await m.query(USERS_HOLDING_A_PLACE_SQL);
      const [storage] = await m.query(WORKSPACE_STORAGE_SQL);
      const status = effectiveStatus({ status: t.status, expiresAt: t.expires_at ? new Date(t.expires_at) : null });
      const state: PlanState = (['trial', 'active', 'grace', 'paused', 'suspended'] as const).includes(status as PlanState)
        ? (status as PlanState)
        : 'active';
      const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
      return {
        plan_name: t.plan_name ?? null,
        state,
        trial_ends_at: state === 'trial' ? iso(t.trial_ends_at) : null,
        grace_ends_at: state === 'grace' ? iso(t.grace_ends_at) : null,
        users_used: Number(users.n),
        users_max: t.max_users ? Number(t.max_users) : null,
        storage_used_bytes: Number(storage?.b ?? 0),
        storage_max_bytes: t.storage_gb ? Number(t.storage_gb) * GB : null,
      };
    });
  }
}
