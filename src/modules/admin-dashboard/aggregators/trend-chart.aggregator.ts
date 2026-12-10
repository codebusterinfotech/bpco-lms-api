// src/modules/admin-dashboard/aggregators/trend-chart.aggregator.ts
import { Injectable } from '@nestjs/common';
import { workspaceTimeZone } from '../../../common/workspace-time-zone';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { TrendChartPayload } from '../dashboard.types';

/**
 * Trend chart widget (backend api-spec §1.2 / flows §3). Last 6 Monday-anchored
 * weeks of enrolments, exactly 6 points oldest-first, gaps filled with 0. The
 * current (partial) week is included as-is; the UI marks it incomplete.
 */
@Injectable()
export class TrendChartAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(): Promise<TrendChartPayload> {
    const rows = await this.tenantDb.runInTenant(async (m) =>
      m.query(
        `
        WITH ist_now AS (SELECT now() AT TIME ZONE $1::text AS n),
             start_ist AS (SELECT date_trunc('week', n) - interval '5 weeks' AS s FROM ist_now),
             weeks AS (
               SELECT generate_series((SELECT s FROM start_ist), (SELECT s FROM start_ist) + interval '5 weeks', interval '1 week') AS wk
             ),
             enrolled AS (
               SELECT date_trunc('week', enrolled_at AT TIME ZONE $1::text) AS wk, COUNT(*)::int c
               FROM enrolments
               WHERE enrolled_at >= ((SELECT s FROM start_ist) AT TIME ZONE $1::text)
               GROUP BY 1
             ),
             finished AS (
               SELECT date_trunc('week', completed_at AT TIME ZONE $1::text) AS wk, COUNT(*)::int c
               FROM enrolments
               WHERE completed_at >= ((SELECT s FROM start_ist) AT TIME ZONE $1::text)
               GROUP BY 1
             )
        SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start,
               COALESCE(e.c, 0)::int AS enrolled, COALESCE(f.c, 0)::int AS finished
        FROM weeks w
        LEFT JOIN enrolled e ON e.wk = w.wk
        LEFT JOIN finished f ON f.wk = w.wk
        ORDER BY w.wk`,
        [await workspaceTimeZone(m)],
      ),
    );
    type Row = { week_start: string; enrolled: number; finished: number };

    return {
      title: 'Enrolments over time',
      period: 'last_6_weeks',
      unit: 'enrolments per week',
      points: rows.map((r: Row) => ({ week_start: r.week_start, value: Number(r.enrolled) })),
      completion_points: rows.map((r: Row) => ({ week_start: r.week_start, value: Number(r.finished) })),
    };
  }
}
