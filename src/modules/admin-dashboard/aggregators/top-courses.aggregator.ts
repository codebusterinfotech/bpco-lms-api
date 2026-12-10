// src/modules/admin-dashboard/aggregators/top-courses.aggregator.ts
import { Injectable } from '@nestjs/common';
import { workspaceTimeZone } from '../../../common/workspace-time-zone';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { TopCourse } from '../dashboard.types';

/**
 * Top courses widget (backend api-spec §1.3 / flows §5). Up to 5 published,
 * non-archived, non-deleted (LF42) courses ranked by this-month enrolment count (course_id ASC
 * tiebreak). completion_rate = this-month completions / this-month enrolments
 * (null when denominator is zero). Courses with zero enrolments are excluded.
 */
@Injectable()
export class TopCoursesAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(): Promise<TopCourse[]> {
    return this.tenantDb.runInTenant(async (m) => {
      const rows = await m.query(
        `
        WITH b AS (
          SELECT (date_trunc('month', now() AT TIME ZONE $1::text) AT TIME ZONE $1::text) AS cur_start
        )
        SELECT c.id AS course_id, c.title,
               COUNT(e.id)::int AS enrolment_count_this_month,
               CASE WHEN COUNT(e.id) > 0
                 THEN (COUNT(*) FILTER (WHERE e.completed_at >= (SELECT cur_start FROM b)))::float / COUNT(e.id)::float
                 ELSE NULL END AS completion_rate_this_month,
               -- LF49: four parts with no overlap (cancelled left out)
               COUNT(*) FILTER (WHERE e.status = 'completed')::int AS done,
               COUNT(*) FILTER (WHERE e.status = 'active' AND e.is_overdue)::int AS overdue,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NOT NULL)::int AS in_progress,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NULL)::int AS not_started
        FROM courses c
        JOIN enrolments e ON e.course_id = c.id AND e.enrolled_at >= (SELECT cur_start FROM b)
        WHERE c.status = 'published' AND c.archived_at IS NULL AND c.deleted_at IS NULL
        GROUP BY c.id, c.title
        HAVING COUNT(e.id) > 0
        ORDER BY enrolment_count_this_month DESC, c.id ASC
        LIMIT 5`,
        [await workspaceTimeZone(m)],
      );

      type Row = {
        course_id: string; title: string; enrolment_count_this_month: number; completion_rate_this_month: number | null;
        done: number; overdue: number; in_progress: number; not_started: number;
      };
      return rows.map((r: Row) => ({
        course_id: r.course_id,
        title: r.title,
        enrolment_count_this_month: Number(r.enrolment_count_this_month),
        completion_rate_this_month:
          r.completion_rate_this_month == null ? null : Math.round(Number(r.completion_rate_this_month) * 100) / 100,
        done: Number(r.done),
        in_progress: Number(r.in_progress),
        not_started: Number(r.not_started),
        overdue: Number(r.overdue),
      }));
    });
  }
}
