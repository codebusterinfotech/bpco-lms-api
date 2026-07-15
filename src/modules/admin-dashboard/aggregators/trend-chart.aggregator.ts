// src/modules/admin-dashboard/aggregators/trend-chart.aggregator.ts
import { Injectable } from '@nestjs/common';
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
    const points = await this.tenantDb.runInTenant(async (m) => {
      const rows = await m.query(`
        WITH ist_now AS (SELECT now() AT TIME ZONE 'Asia/Kolkata' AS n),
             weeks AS (
               SELECT generate_series(
                 date_trunc('week', (SELECT n FROM ist_now)) - interval '5 weeks',
                 date_trunc('week', (SELECT n FROM ist_now)),
                 interval '1 week'
               ) AS wk
             ),
             counts AS (
               SELECT date_trunc('week', enrolled_at AT TIME ZONE 'Asia/Kolkata') AS wk, COUNT(*)::int c
               FROM enrolments
               WHERE enrolled_at >= ((date_trunc('week', (SELECT n FROM ist_now)) - interval '5 weeks')
                                     AT TIME ZONE 'Asia/Kolkata')
               GROUP BY 1
             )
        SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start, COALESCE(c.c, 0)::int AS value
        FROM weeks w LEFT JOIN counts c ON c.wk = w.wk
        ORDER BY w.wk`);
      return rows.map((r: { week_start: string; value: number }) => ({
        week_start: r.week_start,
        value: Number(r.value),
      }));
    });

    return {
      title: 'Enrolments over time',
      period: 'last_6_weeks',
      unit: 'enrolments per week',
      points,
    };
  }
}
