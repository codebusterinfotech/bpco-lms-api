// src/modules/audit/audit-logs.service.ts
import { ForbiddenException, Injectable } from '@nestjs/common';
import { getTenantSchemaOrThrow } from '../../common/context/async-context';
import { describeUserAgent } from '../../common/user-agent';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { ScopeService } from '../reports/scope.service';
import { AuditLogsQueryDto, SignInEventsQueryDto } from './audit-logs.dto';

const SECRET = /password|secret|token|api.?key|hash/i;

/** Never hand a secret to the page, even if a caller once saved one in the JSON. */
export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SECRET.test(k) ? '••••••' : maskSecrets(v)]),
  );
}

/**
 * Who is reading (OP71, DEC-186). A person in the workspace: admins see both tabs whole;
 * an instructor sees "Changes" of the courses they own or co-teach; a manager sees
 * "Sign-in activity" of their direct reports. `null` = ElevityHub (super admin, through the
 * internal API): everything, and the only reader that gets the IP address.
 */
export type AuditViewer = { sub: string; roles: string[] } | null;

const like = (q: string) => `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`;

/** Builds a WHERE clause with numbered parameters. */
function whereBuilder() {
  const params: unknown[] = [];
  const where: string[] = [];
  return {
    params,
    add(sql: (n: number) => string, value: unknown) {
      params.push(value);
      where.push(sql(params.length));
    },
    clause: () => (where.length ? `WHERE ${where.join(' AND ')}` : ''),
  };
}

const pageOf = (q: { page?: number; page_size?: number }) => ({ page: q.page ?? 1, pageSize: q.page_size ?? 50 });

/** Read side of the workspace's audit_logs and sign_in_events (written by common/services). */
@Injectable()
export class AuditLogsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly scope: ScopeService,
  ) {}

  /** "Changes" tab of this request's workspace. */
  list(query: AuditLogsQueryDto, viewer: AuditViewer) {
    return this.changes(getTenantSchemaOrThrow(), query, viewer);
  }

  /** "Sign-in activity" tab of this request's workspace. */
  listSignIns(query: SignInEventsQueryDto, viewer: AuditViewer) {
    return this.signIns(getTenantSchemaOrThrow(), query, viewer);
  }

  async changes(schema: string, query: AuditLogsQueryDto, viewer: AuditViewer) {
    const { page, pageSize } = pageOf(query);
    return this.tenantDb.runInSchema(schema, async (m) => {
      const w = whereBuilder();
      if (viewer && !viewer.roles.includes('tenant_admin')) {
        if (!viewer.roles.includes('instructor')) throw this.forbidden();
        // Instructor: only rows that belong to a course they own or co-teach.
        w.add((n) => `a.course_id = ANY($${n}::uuid[])`, await this.scope.instructorCourses(m, viewer.sub));
      }
      if (query.category) w.add((n) => `a.category = $${n}`, query.category);
      if (query.user_id) w.add((n) => `a.user_id = $${n}`, query.user_id);
      if (query.from) w.add((n) => `a.created_at >= $${n}::date`, query.from);
      if (query.to) w.add((n) => `a.created_at < $${n}::date + 1`, query.to);
      if (query.q?.trim()) {
        w.add((n) => `(a.action ILIKE $${n} OR a.entity_label ILIKE $${n} OR COALESCE(a.actor_label, u.name) ILIKE $${n})`, like(query.q));
      }
      const from = `FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ${w.clause()}`;
      const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, w.params);
      const rows: Array<Record<string, unknown>> = await m.query(
        `SELECT a.id, a.action, a.category, a.entity_type, a.entity_id, a.entity_label, a.course_id,
                a.before_value, a.after_value, a.details, a.ip_address, a.user_agent, a.created_at,
                a.user_id, a.actor_role, COALESCE(a.actor_label, u.name) AS actor
           ${from}
          ORDER BY a.created_at DESC, a.id
          LIMIT $${w.params.length + 1} OFFSET $${w.params.length + 2}`,
        [...w.params, pageSize, (page - 1) * pageSize],
      );
      return {
        data: rows.map(({ ip_address, user_agent, ...r }) => ({
          ...r,
          before_value: maskSecrets(r.before_value),
          after_value: maskSecrets(r.after_value),
          details: maskSecrets(r.details),
          device: user_agent ? describeUserAgent(user_agent as string) : null,
          // DEC-186 (user c): the IP is saved but shown to nobody in the workspace.
          ...(viewer === null ? { ip_address } : {}),
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  async signIns(schema: string, query: SignInEventsQueryDto, viewer: AuditViewer) {
    const { page, pageSize } = pageOf(query);
    return this.tenantDb.runInSchema(schema, async (m) => {
      const w = whereBuilder();
      if (viewer && !viewer.roles.includes('tenant_admin')) {
        if (!viewer.roles.includes('manager')) throw this.forbidden();
        // Manager: only their direct reports (a row with no member is never theirs).
        w.add((n) => `e.user_id = ANY($${n}::uuid[])`, await this.scope.directReports(m, viewer.sub));
      }
      if (query.event) w.add((n) => `e.event = $${n}`, query.event);
      if (query.result) w.add((n) => `e.result = $${n}`, query.result);
      if (query.user_id) w.add((n) => `e.user_id = $${n}`, query.user_id);
      if (query.from) w.add((n) => `e.occurred_at >= $${n}::date`, query.from);
      if (query.to) w.add((n) => `e.occurred_at < $${n}::date + 1`, query.to);
      if (query.q?.trim()) w.add((n) => `(u.name ILIKE $${n} OR e.email_masked ILIKE $${n})`, like(query.q));
      const from = `FROM sign_in_events e LEFT JOIN users u ON u.id = e.user_id ${w.clause()}`;
      const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, w.params);
      const rows: Array<Record<string, unknown>> = await m.query(
        `SELECT e.id, e.occurred_at, e.user_id, u.name AS person, e.email_masked, e.event, e.result, e.reason,
                e.method, e.source, e.attempt_no, e.session_id, e.details, e.ip_address, e.user_agent
           ${from}
          ORDER BY e.occurred_at DESC, e.id
          LIMIT $${w.params.length + 1} OFFSET $${w.params.length + 2}`,
        [...w.params, pageSize, (page - 1) * pageSize],
      );
      return {
        data: rows.map(({ ip_address, user_agent, ...r }) => ({
          ...r,
          details: maskSecrets(r.details),
          device: user_agent ? describeUserAgent(user_agent as string) : null,
          ...(viewer === null ? { ip_address } : {}),
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  /** Our platform log: failed sign-ins at app.elevityhub.com for an email in no workspace (super admin). */
  async platformSignIns(query: SignInEventsQueryDto) {
    const { page, pageSize } = pageOf(query);
    return this.tenantDb.runInSchema('public', async (m) => {
      const w = whereBuilder();
      if (query.event) w.add((n) => `e.event = $${n}`, query.event);
      if (query.result) w.add((n) => `e.result = $${n}`, query.result);
      if (query.from) w.add((n) => `e.occurred_at >= $${n}::date`, query.from);
      if (query.to) w.add((n) => `e.occurred_at < $${n}::date + 1`, query.to);
      if (query.q?.trim()) w.add((n) => `e.email_masked ILIKE $${n}`, like(query.q));
      const from = `FROM public.platform_sign_in_events e ${w.clause()}`;
      const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, w.params);
      const rows: Array<Record<string, unknown>> = await m.query(
        `SELECT e.id, e.occurred_at, e.email_masked, e.event, e.result, e.reason, e.method, e.source,
                e.details, e.ip_address, e.user_agent
           ${from}
          ORDER BY e.occurred_at DESC, e.id
          LIMIT $${w.params.length + 1} OFFSET $${w.params.length + 2}`,
        [...w.params, pageSize, (page - 1) * pageSize],
      );
      return {
        data: rows.map(({ user_agent, ...r }) => ({ ...r, device: user_agent ? describeUserAgent(user_agent as string) : null })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  private forbidden() {
    return new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot see this part of the audit log.' });
  }
}
