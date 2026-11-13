// src/modules/admin-dashboard/aggregators/waiting.aggregator.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { WORKSPACE_STORAGE_SQL } from '../../courses/services/course-storage';
import type { AlertSeverity, WaitingRow, WaitingType } from '../dashboard.types';

const GB = 1024 * 1024 * 1024;
/** Invites count as waiting after this many days, drafts after this many days untouched. */
export const INVITE_WAIT_DAYS = 7;
export const DRAFT_STALE_DAYS = 14;

const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
const TYPE_ORDER: WaitingType[] = [
  'learners_overdue', 'invites_pending', 'drafts_stale', 'certificates_expiring', 'storage_quota_warning',
];

/**
 * LF49 "Waiting for you": each row is a count plus the oldest item's date, so the page can
 * show how long things have waited. Replaces the old alerts list on new admin builds.
 * Most urgent first: severity, then the fixed order above.
 */
@Injectable()
export class WaitingAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(subdomain: string): Promise<WaitingRow[]> {
    return this.tenantDb.runInTenant(async (m) => {
      const rows = await Promise.all([
        this.learnersOverdue(m),
        this.invitesPending(m),
        this.draftsStale(m),
        this.certificatesExpiring(m),
        this.storage(m, subdomain),
      ]);
      return rows
        .filter((r): r is WaitingRow => r !== null)
        .sort((a, b) =>
          SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
    });
  }

  private iso(v: Date | string | null): string | null {
    return v == null ? null : new Date(v).toISOString();
  }

  /** People (not enrolments) past a due date on an active course; same flag as the overdue job. */
  private async learnersOverdue(m: EntityManager): Promise<WaitingRow | null> {
    const [r] = await m.query(
      `SELECT COUNT(DISTINCT e.user_id)::int AS c, MIN(e.due_date) AS oldest
         FROM enrolments e JOIN users u ON u.id = e.user_id AND u.deleted_at IS NULL
        WHERE e.is_overdue = true AND e.status = 'active'`,
    );
    if (Number(r.c) < 1) return null;
    return {
      type: 'learners_overdue', severity: 'warning', count: Number(r.c), oldest_at: this.iso(r.oldest),
      action_label: 'Open overdue report', action_kind: 'route', action_route: '/admin/reports/overdue-at-risk',
    };
  }

  /** Invited people who have not accepted after INVITE_WAIT_DAYS (invited = created as pending_invite). */
  private async invitesPending(m: EntityManager): Promise<WaitingRow | null> {
    const [r] = await m.query(
      `SELECT COUNT(*)::int AS c, MIN(created_at) AS oldest FROM users
        WHERE deleted_at IS NULL AND status = 'pending_invite' AND invite_accepted_at IS NULL
          AND created_at <= now() - make_interval(days => $1)`,
      [INVITE_WAIT_DAYS],
    );
    if (Number(r.c) < 1) return null;
    return {
      type: 'invites_pending', severity: 'info', count: Number(r.c), oldest_at: this.iso(r.oldest),
      action_label: 'Open users', action_kind: 'route', action_route: '/admin/users',
    };
  }

  /** Draft courses nobody has changed for DRAFT_STALE_DAYS. */
  private async draftsStale(m: EntityManager): Promise<WaitingRow | null> {
    const [r] = await m.query(
      `SELECT COUNT(*)::int AS c, MIN(updated_at) AS oldest FROM courses
        WHERE status = 'draft' AND deleted_at IS NULL AND archived_at IS NULL
          AND updated_at <= now() - make_interval(days => $1)`,
      [DRAFT_STALE_DAYS],
    );
    if (Number(r.c) < 1) return null;
    return {
      type: 'drafts_stale', severity: 'info', count: Number(r.c), oldest_at: this.iso(r.oldest),
      action_label: 'Open courses', action_kind: 'route', action_route: '/admin/courses',
    };
  }

  /** Same rule as the certificates alert; oldest_at = the soonest expiry. */
  private async certificatesExpiring(m: EntityManager): Promise<WaitingRow | null> {
    const [r] = await m.query(
      `SELECT COUNT(*)::int AS c, MIN(expires_at) AS soonest FROM certificates
        WHERE is_revoked = false AND status IN ('active', 'expiring_soon')
          AND expires_at IS NOT NULL AND expires_at BETWEEN now() AND now() + interval '30 days'`,
    );
    if (Number(r.c) < 1) return null;
    return {
      type: 'certificates_expiring', severity: 'info', count: Number(r.c), oldest_at: this.iso(r.soonest),
      action_label: 'View certificates', action_kind: 'route',
      action_route: '/admin/reports/certificate-issuance?status=expiring_soon',
    };
  }

  /** Same thresholds as the storage alert: from 80% (critical from 95%); no limit = no row. */
  private async storage(m: EntityManager, subdomain: string): Promise<WaitingRow | null> {
    const [used] = await m.query(WORKSPACE_STORAGE_SQL);
    const [quota] = await m.query(`SELECT storage_gb AS gb FROM public.tenants WHERE subdomain = $1`, [subdomain]);
    const quotaGb = Number(quota?.gb ?? 0);
    if (!quotaGb) return null;
    const ratio = Number(used?.b ?? 0) / (quotaGb * GB);
    if (ratio < 0.8) return null;
    return {
      type: 'storage_quota_warning', severity: ratio >= 0.95 ? 'critical' : 'warning', count: Math.round(ratio * 100),
      oldest_at: null, ratio: Math.round(ratio * 1000) / 1000,
      action_label: 'Upgrade plan', action_kind: 'billing', action_route: null,
    };
  }
}
