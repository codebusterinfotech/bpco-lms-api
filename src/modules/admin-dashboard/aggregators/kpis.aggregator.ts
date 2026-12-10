// src/modules/admin-dashboard/aggregators/kpis.aggregator.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import type { KpiValue, KpisPayload } from '../dashboard.types';
import { workspaceTimeZone } from '../../../common/workspace-time-zone';

/** Current + previous calendar-month boundaries in the workspace time zone (OP224), as UTC instants. */
interface Bounds {
  cur_start: string;
  cur_end: string;
  prev_start: string;
  prev_end: string;
}

/**
 * KPI widget (backend api-spec §1.1 / flows §2). Four fixed counts, each with a
 * previous-month value over the same day-of-month range for a fair delta.
 * "This month" = current calendar month in the workspace time zone (OP224).
 */
@Injectable()
export class KpisAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async run(): Promise<KpisPayload> {
    return this.tenantDb.runInTenant(async (m) => {
      const b = await this.bounds(m);
      const [learners, courses, completions, certs] = await Promise.all([
        this.learnersActive(m, b),
        this.activeCourses(m, b),
        this.completions(m, b),
        this.certsIssued(m, b),
      ]);
      return {
        learners_active_this_month: learners,
        active_courses: courses,
        course_completions_this_month: completions,
        certificates_issued_this_month: certs,
      };
    });
  }

  /** One round-trip for all four month boundaries. Double AT TIME ZONE: first converts UTC to
   *  the workspace zone to truncate, second converts the boundary back to UTC. */
  private async bounds(m: EntityManager): Promise<Bounds> {
    const [row] = await m.query(
      `
      WITH ist AS (SELECT now() AT TIME ZONE $1::text AS n),
           t AS (SELECT date_trunc('month', n) AS cur_ist, n FROM ist)
      SELECT
        (cur_ist AT TIME ZONE $1::text) AS cur_start,
        now() AS cur_end,
        ((cur_ist - interval '1 month') AT TIME ZONE $1::text) AS prev_start,
        (((cur_ist - interval '1 month') + (n - cur_ist)) AT TIME ZONE $1::text) AS prev_end
      FROM t`,
      [await workspaceTimeZone(m)],
    );
    return row as Bounds;
  }

  private async count(m: EntityManager, sql: string, params: unknown[]): Promise<number> {
    const [row] = await m.query(sql, params);
    return Number(row.c);
  }

  private async learnersActive(m: EntityManager, b: Bounds): Promise<KpiValue> {
    const q = (s: string, e: string) =>
      this.count(
        m,
        `SELECT COUNT(DISTINCT id)::int c FROM users WHERE last_login_at >= $1 AND last_login_at <= $2 AND deleted_at IS NULL`,
        [s, e],
      );
    return this.build(await q(b.cur_start, b.cur_end), await q(b.prev_start, b.prev_end), true);
  }

  private async activeCourses(m: EntityManager, b: Bounds): Promise<KpiValue> {
    const current = await this.count(
      m,
      `SELECT COUNT(*)::int c FROM courses WHERE status = 'published' AND archived_at IS NULL AND deleted_at IS NULL`,
      [],
    );
    // "as of" previous-period end: published on/before prev_end and not yet archived or deleted then (LF42).
    const previous = await this.count(
      m,
      `SELECT COUNT(*)::int c FROM courses
        WHERE published_at IS NOT NULL AND published_at <= $1
          AND (archived_at IS NULL OR archived_at > $1)
          AND (deleted_at IS NULL OR deleted_at > $1)`,
      [b.prev_end],
    );
    return this.build(current, previous, true);
  }

  private async completions(m: EntityManager, b: Bounds): Promise<KpiValue> {
    const q = (s: string, e: string) =>
      this.count(
        m,
        `SELECT COUNT(*)::int c FROM enrolments WHERE completed_at >= $1 AND completed_at <= $2`,
        [s, e],
      );
    return this.build(await q(b.cur_start, b.cur_end), await q(b.prev_start, b.prev_end), true);
  }

  private async certsIssued(m: EntityManager, b: Bounds): Promise<KpiValue> {
    const q = (s: string, e: string) =>
      this.count(
        m,
        `SELECT COUNT(*)::int c FROM certificates WHERE issued_at >= $1 AND issued_at <= $2 AND is_revoked = false`,
        [s, e],
      );
    return this.build(await q(b.cur_start, b.cur_end), await q(b.prev_start, b.prev_end), true);
  }

  private build(current: number, previous: number, isFavourable: boolean): KpiValue {
    const deltaPercent = previous === 0 ? 0 : ((current - previous) / previous) * 100;
    const direction = Math.abs(deltaPercent) < 0.5 ? 'flat' : deltaPercent > 0 ? 'up' : 'down';
    return {
      value: current,
      previous_value: previous,
      delta_percent: Math.round(deltaPercent * 10) / 10,
      direction,
      is_favourable: isFavourable,
    };
  }
}
