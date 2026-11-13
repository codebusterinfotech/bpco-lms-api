// src/modules/admin-dashboard/aggregators/alerts.aggregator.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { DashboardAlert, AlertSeverity } from '../dashboard.types';
import { WORKSPACE_STORAGE_SQL } from '../../courses/services/course-storage';

const GB = 1024 * 1024 * 1024;
const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

/**
 * Alerts widget (backend api-spec §1.5 / flows §6). Up to three request-time
 * alerts (no cron): storage quota, certificates expiring in 30 days, learners
 * at risk. Thresholds are fixed in Phase 1. Adapted to the real schema: storage
 * quota is the tenant's own limit (public.tenants.storage_gb, set by marketing), used
 * bytes from SUM(courses.storage_bytes); at-risk reuses enrolments.is_overdue.
 */
@Injectable()
export class AlertsAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(subdomain: string): Promise<DashboardAlert[]> {
    return this.tenantDb.runInTenant(async (m) => {
      const [storage, certs, atRisk] = await Promise.all([
        this.storage(m, subdomain),
        this.certsExpiring(m),
        this.learnersAtRisk(m),
      ]);
      return [storage, certs, atRisk]
        .filter((a): a is DashboardAlert => a !== null)
        .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.type.localeCompare(b.type));
    });
  }

  private async storage(m: EntityManager, subdomain: string): Promise<DashboardAlert | null> {
    const [usedRow] = await m.query(WORKSPACE_STORAGE_SQL); // LF22: same count as uploads and the builder
    const [quotaRow] = await m.query(
      `SELECT t.storage_gb AS gb FROM public.tenants t WHERE t.subdomain = $1`,
      [subdomain],
    );
    const usedBytes = Number(usedRow?.b ?? 0);
    const quotaGb = Number(quotaRow?.gb ?? 0);
    if (!quotaGb) return null; // no quota configured -> no alert
    const quotaBytes = quotaGb * GB;
    const ratio = usedBytes / quotaBytes;
    if (ratio < 0.8) return null;
    const usedGb = Math.round((usedBytes / GB) * 10) / 10;
    return {
      type: 'storage_quota_warning',
      severity: ratio >= 0.95 ? 'critical' : 'warning',
      title: `Storage ${Math.round(ratio * 100)}% used`,
      detail: `${usedGb} GB of ${quotaGb} GB`,
      action_label: 'Upgrade plan',
      action_kind: 'billing', // LF24: billing lives in the customer portal, there is no admin billing page
      action_route: null,
    };
  }

  private async certsExpiring(m: EntityManager): Promise<DashboardAlert | null> {
    const [row] = await m.query(`
      SELECT COUNT(*)::int AS c FROM certificates
       WHERE is_revoked = false
         AND status IN ('active', 'expiring_soon')
         AND expires_at IS NOT NULL
         AND expires_at BETWEEN now() AND now() + interval '30 days'`);
    const count = Number(row.c);
    if (count < 1) return null;
    return {
      type: 'certificates_expiring',
      severity: 'info',
      title: `${count} certificate${count === 1 ? '' : 's'} expiring in 30 days`,
      detail: 'Learners can renew by retaking the source course',
      action_label: 'View certificates',
      action_kind: 'route',
      action_route: '/admin/reports/certificate-issuance?status=expiring_soon',
    };
  }

  private async learnersAtRisk(m: EntityManager): Promise<DashboardAlert | null> {
    const [row] = await m.query(
      `SELECT COUNT(DISTINCT user_id)::int AS c FROM enrolments WHERE is_overdue = true AND status = 'active'`,
    );
    const count = Number(row.c);
    if (count < 1) return null;
    return {
      type: 'learners_at_risk',
      severity: 'warning',
      title: `${count} learner${count === 1 ? '' : 's'} overdue on required courses`,
      detail: 'Past the due date on an active course', // LF49: the flag is set as soon as the due date passes
      action_label: 'View at-risk report',
      action_kind: 'route',
      action_route: '/admin/reports/overdue-at-risk',
    };
  }
}
