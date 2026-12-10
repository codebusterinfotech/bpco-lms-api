// src/modules/admin-dashboard/aggregators/people.aggregator.ts
import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { workspaceTimeZone } from '../../../common/workspace-time-zone';
import type { DepartmentProgress, DueWeek, JoinerStatus, NewJoinersPayload, OnTimeRate } from '../dashboard.types';

/** Joined within this many days = a new joiner; under JUST_JOINED_DAYS nobody is "behind" yet. */
export const NEW_JOINER_DAYS = 30;
export const JUST_JOINED_DAYS = 7;
const NEW_JOINERS_SHOWN = 8;
const DEPARTMENTS_SHOWN = 8;

/** Enrolments that count for people sections: not cancelled, on a live course, for a person who still exists. */
const LIVE_FROM = `
  FROM enrolments e
  JOIN users u ON u.id = e.user_id AND u.deleted_at IS NULL
  JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL`;
const LIVE_WHERE = `e.status IN ('active', 'completed')`;

/**
 * LF49 HR and owner sections: on-time rate, learning hours, progress by department,
 * new joiners and due dates ahead. Each method is its own dashboard part, so one
 * failing query only blanks its own card. Weeks and months are in the workspace time zone (OP224).
 */
@Injectable()
export class PeopleAggregator {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /**
   * Of enrolments whose due date fell between the month start (workspace zone) and now, the share
   * finished on or before the due date. Last month = same elapsed part of last month
   * (as the KPIs). null when nothing fell due.
   */
  async onTimeRate(): Promise<OnTimeRate> {
    const [r] = await this.tenantDb.runInTenant(async (m) =>
      m.query(
        `
        WITH t AS (SELECT date_trunc('month', now() AT TIME ZONE $1::text) AS cur_ist,
                          now() AT TIME ZONE $1::text AS n),
             b AS (SELECT (cur_ist AT TIME ZONE $1::text) AS cs, now() AS ce,
                          ((cur_ist - interval '1 month') AT TIME ZONE $1::text) AS ps,
                          (((cur_ist - interval '1 month') + (n - cur_ist)) AT TIME ZONE $1::text) AS pe
                     FROM t)
        SELECT
          COUNT(*) FILTER (WHERE e.due_date >= b.cs AND e.due_date <= b.ce)::int AS cur_due,
          COUNT(*) FILTER (WHERE e.due_date >= b.cs AND e.due_date <= b.ce
                             AND e.completed_at IS NOT NULL AND e.completed_at <= e.due_date)::int AS cur_on_time,
          COUNT(*) FILTER (WHERE e.due_date >= b.ps AND e.due_date <= b.pe)::int AS prev_due,
          COUNT(*) FILTER (WHERE e.due_date >= b.ps AND e.due_date <= b.pe
                             AND e.completed_at IS NOT NULL AND e.completed_at <= e.due_date)::int AS prev_on_time
        ${LIVE_FROM}, b
         WHERE ${LIVE_WHERE} AND e.due_date IS NOT NULL`,
        [await workspaceTimeZone(m)],
      ),
    );
    const pct = (onTime: number, due: number) => (due > 0 ? Math.round((onTime * 100) / due) : null);
    return {
      value: pct(Number(r.cur_on_time), Number(r.cur_due)),
      previous_value: pct(Number(r.prev_on_time), Number(r.prev_due)),
      due_count: Number(r.cur_due),
    };
  }

  /** Total hours learners have had lessons open, all time (lesson_progress keeps a running total, no daily record). */
  async learningHoursTotal(): Promise<number> {
    const [r] = await this.tenantDb.runInTenant((m) =>
      m.query(
        `SELECT COALESCE(SUM(lp.time_spent_seconds), 0)::bigint AS s
           FROM lesson_progress lp JOIN users u ON u.id = lp.user_id AND u.deleted_at IS NULL`,
      ),
    );
    return Math.round(Number(r.s) / 3600);
  }

  /** Per department: done / in progress / not started / overdue (no overlap). Most overdue first; "no department" last. */
  async departments(): Promise<DepartmentProgress[]> {
    const rows = await this.tenantDb.runInTenant((m) =>
      m.query(`
        SELECT d.id AS department_id, d.name,
               COUNT(*) FILTER (WHERE e.status = 'completed')::int AS done,
               COUNT(*) FILTER (WHERE e.status = 'active' AND e.is_overdue)::int AS overdue,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NOT NULL)::int AS in_progress,
               COUNT(*) FILTER (WHERE e.status = 'active' AND NOT e.is_overdue AND e.started_at IS NULL)::int AS not_started
        ${LIVE_FROM}
          LEFT JOIN departments d ON d.id = u.department_id AND d.deleted_at IS NULL
         WHERE ${LIVE_WHERE}
        GROUP BY d.id, d.name
        ORDER BY (d.id IS NULL), overdue DESC, d.name`),
    );
    type Row = { department_id: string | null; name: string | null; done: number; overdue: number; in_progress: number; not_started: number };
    const all = rows.map((r: Row) => ({
      department_id: r.department_id, name: r.name,
      done: Number(r.done), in_progress: Number(r.in_progress), not_started: Number(r.not_started), overdue: Number(r.overdue),
    })) as DepartmentProgress[];
    const named = all.filter((d) => d.department_id !== null).slice(0, DEPARTMENTS_SHOWN);
    const none = all.find((d) => d.department_id === null);
    return none ? [...named, none] : named;
  }

  /**
   * People whose joining date is in the last NEW_JOINER_DAYS (workspace zone). Order: behind, not started,
   * no courses, on track, just joined; then earliest joiner first. People with no joining date
   * are not listed.
   */
  async newJoiners(): Promise<NewJoinersPayload> {
    const rows = await this.tenantDb.runInTenant(async (m) =>
      m.query(
        `WITH today AS (SELECT (now() AT TIME ZONE $2::text)::date AS d),
              joiners AS (
                SELECT u.id, u.name, u.joining_date, dep.name AS department
                  FROM users u
                  LEFT JOIN departments dep ON dep.id = u.department_id AND dep.deleted_at IS NULL, today
                 WHERE u.deleted_at IS NULL AND u.status IN ('active', 'pending_invite')
                   AND u.joining_date IS NOT NULL
                   AND u.joining_date > today.d - $1::int AND u.joining_date <= today.d
              )
         SELECT j.id, j.name, j.department, to_char(j.joining_date, 'YYYY-MM-DD') AS joining_date,
                (SELECT today.d - j.joining_date FROM today) AS days_in,
                COUNT(e.id)::int AS assigned,
                COUNT(e.id) FILTER (WHERE e.status = 'completed')::int AS completed,
                COUNT(e.id) FILTER (WHERE e.status = 'active' AND e.is_overdue)::int AS overdue,
                COUNT(e.id) FILTER (WHERE e.status = 'active' AND e.started_at IS NOT NULL)::int AS started_open,
                (SELECT e2.id FROM enrolments e2 JOIN courses c2 ON c2.id = e2.course_id AND c2.deleted_at IS NULL
                  WHERE e2.user_id = j.id AND e2.status = 'active'
                  ORDER BY e2.is_overdue DESC, e2.due_date ASC NULLS LAST, e2.enrolled_at ASC LIMIT 1) AS remind_enrolment_id
           FROM joiners j
           LEFT JOIN enrolments e ON e.user_id = j.id AND e.status IN ('active', 'completed')
                AND EXISTS (SELECT 1 FROM courses c WHERE c.id = e.course_id AND c.deleted_at IS NULL)
          GROUP BY j.id, j.name, j.department, j.joining_date`,
        [NEW_JOINER_DAYS, await workspaceTimeZone(m)],
      ),
    );
    type Row = {
      id: string; name: string; department: string | null; joining_date: string; days_in: number;
      assigned: number; completed: number; overdue: number; started_open: number; remind_enrolment_id: string | null;
    };
    const rank: Record<JoinerStatus, number> = { behind: 0, not_started: 1, no_courses: 2, on_track: 3, just_joined: 4 };
    const items = rows.map((r: Row) => {
      const assigned = Number(r.assigned);
      const completed = Number(r.completed);
      const days = Number(r.days_in);
      let status: JoinerStatus;
      if (Number(r.overdue) > 0) status = 'behind';
      else if (assigned === 0) status = days < JUST_JOINED_DAYS ? 'just_joined' : 'no_courses';
      else if (days < JUST_JOINED_DAYS) status = 'just_joined';
      else if (completed === 0 && Number(r.started_open) === 0) status = 'not_started';
      else status = 'on_track';
      return {
        user_id: r.id, name: r.name, department: r.department, joining_date: r.joining_date,
        assigned, completed, status, remind_enrolment_id: r.remind_enrolment_id ?? null,
      };
    });
    items.sort((a: { status: JoinerStatus; joining_date: string }, b: { status: JoinerStatus; joining_date: string }) =>
      rank[a.status] - rank[b.status] || a.joining_date.localeCompare(b.joining_date));
    return { total: items.length, items: items.slice(0, NEW_JOINERS_SHOWN) };
  }

  /** This week (workspace zone) and the next three: enrolments falling due each week, and how many of those are done. */
  async dueAhead(): Promise<DueWeek[]> {
    const rows = await this.tenantDb.runInTenant(async (m) =>
      m.query(
        `
        WITH w0 AS (SELECT date_trunc('week', now() AT TIME ZONE $1::text) AS s),
             weeks AS (SELECT generate_series((SELECT s FROM w0), (SELECT s FROM w0) + interval '3 weeks', interval '1 week') AS wk),
             due AS (
               SELECT date_trunc('week', e.due_date AT TIME ZONE $1::text) AS wk,
                      COUNT(*)::int AS due, COUNT(*) FILTER (WHERE e.status = 'completed')::int AS done
               ${LIVE_FROM}
               WHERE ${LIVE_WHERE}
                 AND e.due_date >= ((SELECT s FROM w0) AT TIME ZONE $1::text)
                 AND e.due_date <  (((SELECT s FROM w0) + interval '4 weeks') AT TIME ZONE $1::text)
               GROUP BY 1)
        SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start, COALESCE(d.due, 0)::int AS due, COALESCE(d.done, 0)::int AS done
          FROM weeks w LEFT JOIN due d ON d.wk = w.wk ORDER BY w.wk`,
        [await workspaceTimeZone(m)],
      ),
    );
    return rows.map((r: { week_start: string; due: number; done: number }) => ({
      week_start: r.week_start, due: Number(r.due), done: Number(r.done),
    }));
  }
}
