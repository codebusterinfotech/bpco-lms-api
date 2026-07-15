// src/modules/admin-dashboard/aggregators/activity-feed.aggregator.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { ActivityEvent } from '../dashboard.types';

/**
 * Activity feed widget (backend api-spec §1.4 / flows §4). UNION of four event
 * streams (enrolments created, courses completed, certificates issued, final
 * quiz attempts), each bounded to 15 rows, merged and re-sorted to the latest 15.
 * Adapted to the real schema: completions live on enrolments.completed_at (no
 * course_completions table); the "final" quiz attempt is the latest submitted
 * one per (user, quiz); id is type-prefixed so a created+completed enrolment
 * (same row id) yields two distinct feed keys.
 */
@Injectable()
export class ActivityFeedAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(): Promise<ActivityEvent[]> {
    return this.tenantDb.runInTenant(async (m: EntityManager) => {
      const rows = await m.query(`
        (
          SELECT 'ec:' || e.id::text AS id, 'enrolment_created' AS type, e.enrolled_at AS occurred_at,
                 u.name AS actor_display_name, c.title AS subject_title, NULL::text AS reference_id
          FROM enrolments e
          JOIN users u ON u.id = e.user_id
          JOIN courses c ON c.id = e.course_id
          ORDER BY e.enrolled_at DESC
          LIMIT 15
        )
        UNION ALL
        (
          SELECT 'cc:' || e.id::text, 'course_completed', e.completed_at,
                 u.name, c.title, NULL::text
          FROM enrolments e
          JOIN users u ON u.id = e.user_id
          JOIN courses c ON c.id = e.course_id
          WHERE e.completed_at IS NOT NULL
          ORDER BY e.completed_at DESC
          LIMIT 15
        )
        UNION ALL
        (
          SELECT 'ci:' || cert.id::text, 'certificate_issued', cert.issued_at,
                 COALESCE(u.name, cert.learner_name_snapshot),
                 COALESCE(c.title, cert.course_title_snapshot),
                 cert.certificate_id_text
          FROM certificates cert
          LEFT JOIN users u ON u.id = cert.user_id
          LEFT JOIN courses c ON c.id = cert.course_id
          WHERE cert.is_revoked = false AND cert.issued_at IS NOT NULL
          ORDER BY cert.issued_at DESC
          LIMIT 15
        )
        UNION ALL
        (
          SELECT 'qz:' || qa.id::text,
                 CASE WHEN qa.passed THEN 'quiz_passed' ELSE 'quiz_failed' END,
                 qa.submitted_at, u.name, c.title, NULL::text
          FROM quiz_attempts qa
          JOIN enrolments e ON e.id = qa.enrolment_id
          JOIN users u ON u.id = qa.user_id
          JOIN courses c ON c.id = e.course_id
          WHERE qa.submitted_at IS NOT NULL
            AND qa.id IN (
              SELECT DISTINCT ON (user_id, quiz_id) id
              FROM quiz_attempts
              WHERE submitted_at IS NOT NULL
              ORDER BY user_id, quiz_id, submitted_at DESC
            )
          ORDER BY qa.submitted_at DESC
          LIMIT 15
        )
        ORDER BY occurred_at DESC
        LIMIT 15`);

      return rows.map(
        (r: {
          id: string;
          type: ActivityEvent['type'];
          occurred_at: string | Date;
          actor_display_name: string | null;
          subject_title: string | null;
          reference_id: string | null;
        }) => ({
          id: r.id,
          type: r.type,
          occurred_at: new Date(r.occurred_at).toISOString(),
          actor_display_name: r.actor_display_name ?? 'Unknown',
          subject_title: r.subject_title ?? 'Untitled',
          reference_id: r.reference_id ?? null,
        }),
      );
    });
  }
}
