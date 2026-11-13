// src/modules/admin-dashboard/aggregators/setup.aggregator.ts
import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { SetupPayload } from '../dashboard.types';

/** tenant_onboarding step that records "Hide this" on the dashboard's Get started card. */
export const SETUP_HIDE_STEP = 'dashboard_get_started';

/**
 * LF49 "Get started" checklist: five counts the card turns into ticks (logo, a course,
 * a published course, a learner, an assignment) plus whether an admin hid the card.
 * Logo = the Branding upload (tenant_settings.logo_storage_key). A learner = someone with
 * the learner role who is not a workspace admin.
 */
@Injectable()
export class SetupAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(): Promise<SetupPayload> {
    return this.tenantDb.runInTenant(async (m) => {
      const [r] = await m.query(
        `SELECT
           EXISTS (SELECT 1 FROM tenant_settings WHERE logo_storage_key IS NOT NULL) AS logo_set,
           (SELECT COUNT(*)::int FROM courses WHERE deleted_at IS NULL) AS courses,
           (SELECT COUNT(*)::int FROM courses
             WHERE status = 'published' AND archived_at IS NULL AND deleted_at IS NULL) AS published,
           (SELECT COUNT(DISTINCT u.id)::int FROM users u
              JOIN user_roles r ON r.user_id = u.id AND r.role = 'learner'
             WHERE u.deleted_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM user_roles a WHERE a.user_id = u.id AND a.role = 'tenant_admin')) AS learners,
           (SELECT COUNT(*)::int FROM enrolments WHERE status <> 'cancelled') AS assigned,
           EXISTS (SELECT 1 FROM tenant_onboarding WHERE step_key = $1 AND dismissed) AS hidden`,
        [SETUP_HIDE_STEP],
      );
      return {
        logo_set: r.logo_set === true,
        courses: Number(r.courses),
        published: Number(r.published),
        learners: Number(r.learners),
        assigned: Number(r.assigned),
        hidden: r.hidden === true,
      };
    });
  }

  /** "Hide this": remembered for the whole workspace. */
  async hide(): Promise<void> {
    await this.tenantDb.runInTenant((m) =>
      m.query(
        `INSERT INTO tenant_onboarding (step_key, dismissed, dismissed_at)
         VALUES ($1, true, now())
         ON CONFLICT (step_key) DO UPDATE SET dismissed = true, dismissed_at = now()`,
        [SETUP_HIDE_STEP],
      ),
    );
  }
}
