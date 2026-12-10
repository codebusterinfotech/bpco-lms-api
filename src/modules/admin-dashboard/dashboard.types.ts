// src/modules/admin-dashboard/dashboard.types.ts
// Response contract for M6.5 Admin Dashboard (backend api-spec §1). snake_case
// wire format to match the admin-ui packet consumer.

export type KpiDirection = 'up' | 'down' | 'flat';

export interface KpiValue {
  value: number;
  previous_value: number;
  delta_percent: number;
  direction: KpiDirection;
  is_favourable: boolean;
}

export interface KpisPayload {
  learners_active_this_month: KpiValue;
  active_courses: KpiValue;
  course_completions_this_month: KpiValue;
  certificates_issued_this_month: KpiValue;
}

export interface TrendPoint {
  week_start: string; // YYYY-MM-DD (Monday, tenant timezone)
  value: number;
}

export interface TrendChartPayload {
  title: string;
  period: string;
  unit: string;
  /** Enrolments per week. */
  points: TrendPoint[];
  /** LF49: courses finished per week, same six weeks. */
  completion_points: TrendPoint[];
}

export type ActivityType =
  | 'enrolment_created'
  | 'course_completed'
  | 'certificate_issued'
  | 'quiz_passed'
  | 'quiz_failed';

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  occurred_at: string; // ISO 8601 UTC
  actor_display_name: string;
  subject_title: string;
  reference_id: string | null;
}

export interface TopCourse {
  course_id: string;
  title: string;
  enrolment_count_this_month: number;
  completion_rate_this_month: number | null;
  /** LF49: this month's enrolments (not cancelled) split four ways, no overlap: done, in progress, not started, overdue. */
  done: number;
  in_progress: number;
  not_started: number;
  overdue: number;
}

export type AlertType =
  | 'storage_quota_warning'
  | 'certificates_expiring'
  | 'learners_at_risk';
export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface DashboardAlert {
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  detail: string;
  action_label: string;
  /** LF24: 'route' = an admin page (action_route); 'billing' = the customer portal (action_route is null). */
  action_kind: 'route' | 'billing';
  action_route: string | null;
}

export interface DashboardWarning {
  widget: string;
  reason: string;
}

// ---- LF49 (batch 8): what to do next, HR and owner sections ----------------

/** "Get started" checklist (shown until all five are done or an admin hides it). */
export interface SetupPayload {
  logo_set: boolean;
  courses: number;
  published: number;
  learners: number;
  assigned: number;
  hidden: boolean;
}

export type WaitingType =
  | 'learners_overdue'
  | 'invites_pending'
  | 'drafts_stale'
  | 'certificates_expiring'
  | 'storage_quota_warning';

/** One "Waiting for you" row: how many, and since when the oldest has waited. */
export interface WaitingRow {
  type: WaitingType;
  severity: AlertSeverity;
  count: number;
  /** Oldest due date / invite / last draft edit; soonest expiry for certificates; null for storage. */
  oldest_at: string | null;
  /** Storage only: used share 0..1. */
  ratio?: number;
  action_label: string;
  action_kind: 'route' | 'billing';
  action_route: string | null;
}

/** Of enrolments due so far this month, the share finished on or before the due date. */
export interface OnTimeRate {
  /** Whole percent, null when nothing fell due in the period. */
  value: number | null;
  previous_value: number | null;
  due_count: number;
}

export interface DepartmentProgress {
  /** null = people with no department. */
  department_id: string | null;
  name: string | null;
  done: number;
  in_progress: number;
  not_started: number;
  overdue: number;
}

export type PlanState = 'trial' | 'active' | 'grace' | 'paused' | 'suspended';

/** What the workspace is on and how much of it is used (the LMS has no renewal date; billing lives in the portal). */
export interface PlanPayload {
  plan_name: string | null;
  state: PlanState;
  trial_ends_at: string | null;
  grace_ends_at: string | null;
  users_used: number;
  users_max: number | null;
  storage_used_bytes: number;
  storage_max_bytes: number | null;
}

export type JoinerStatus = 'behind' | 'not_started' | 'no_courses' | 'on_track' | 'just_joined';

export interface NewJoiner {
  user_id: string;
  name: string;
  department: string | null;
  joining_date: string; // YYYY-MM-DD
  assigned: number;
  completed: number;
  status: JoinerStatus;
  /** The open enrolment a "Remind" goes to (overdue first, then nearest due, then oldest); null when none. */
  remind_enrolment_id: string | null;
}

export interface NewJoinersPayload {
  total: number;
  items: NewJoiner[];
}

export interface DueWeek {
  week_start: string; // YYYY-MM-DD, Monday in the workspace time zone (OP224)
  due: number;
  done: number;
}

export interface DashboardSummary {
  tenant_id: string;
  tenant_display_name: string;
  generated_at: string;
  cache_hit: boolean;
  kpis: KpisPayload | null;
  trend_chart: TrendChartPayload | null;
  activity_feed: ActivityEvent[] | null;
  top_courses: TopCourse[] | null;
  /** Kept for admin builds older than LF49; new builds read `waiting`. */
  alerts: DashboardAlert[] | null;
  setup: SetupPayload | null;
  waiting: WaitingRow[] | null;
  on_time_rate: OnTimeRate | null;
  learning_hours_total: number | null;
  departments: DepartmentProgress[] | null;
  plan: PlanPayload | null;
  new_joiners: NewJoinersPayload | null;
  due_ahead: DueWeek[] | null;
  warnings: DashboardWarning[];
}
