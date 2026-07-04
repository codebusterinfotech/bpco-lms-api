// src/modules/reports/scope.service.ts
import { ForbiddenException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AccessTokenPayload } from '../auth/auth.constants';

export type ScopeName = 'tenant' | 'manager_team' | 'instructor_courses';

export interface RequestScope {
  role: 'tenant_admin' | 'manager' | 'instructor';
  scope: ScopeName;
  scopeOwnerId: string | null;
  /** Direct-report user ids (manager) — null for tenant/instructor. */
  resolvedUserIds: string[] | null;
  /** Owned/collaborated course ids (instructor) — null for tenant/manager. */
  resolvedCourseIds: string[] | null;
}

/**
 * Resolves the effective RequestScope for M5 report/manager endpoints
 * (scope.md §6, api-spec Appendix B). The highest-privilege applicable scope is
 * chosen unless an endpoint forces a context (e.g. the manager dashboard is
 * always manager-team even for an admin+manager).
 */
@Injectable()
export class ScopeService {
  /**
   * @param prefer  which context this endpoint wants. 'tenant' lets an admin see
   *   everything; 'manager' forces manager-team scope (dashboard/team endpoints).
   * @param allowInstructor  whether instructor scope is permitted on this report.
   */
  async resolve(
    m: EntityManager,
    user: AccessTokenPayload,
    opts: { prefer?: 'tenant' | 'manager'; allowInstructor?: boolean; adminOnly?: boolean } = {},
  ): Promise<RequestScope> {
    const roles = user.roles ?? [];
    const isAdmin = roles.includes('tenant_admin');
    const isManager = roles.includes('manager');
    const isInstructor = roles.includes('instructor');

    if (opts.adminOnly) {
      if (!isAdmin) throw this.forbidden();
      return { role: 'tenant_admin', scope: 'tenant', scopeOwnerId: null, resolvedUserIds: null, resolvedCourseIds: null };
    }

    // Manager-context endpoints (dashboard/team): require the manager role.
    if (opts.prefer === 'manager') {
      if (!isManager) throw this.forbidden();
      return {
        role: 'manager',
        scope: 'manager_team',
        scopeOwnerId: user.sub,
        resolvedUserIds: await this.directReports(m, user.sub),
        resolvedCourseIds: null,
      };
    }

    // Tenant admin sees everything.
    if (isAdmin) {
      return { role: 'tenant_admin', scope: 'tenant', scopeOwnerId: null, resolvedUserIds: null, resolvedCourseIds: null };
    }
    // Manager sees direct reports.
    if (isManager) {
      return {
        role: 'manager',
        scope: 'manager_team',
        scopeOwnerId: user.sub,
        resolvedUserIds: await this.directReports(m, user.sub),
        resolvedCourseIds: null,
      };
    }
    // Instructor sees owned/collaborated courses (when the report allows it).
    if (isInstructor && opts.allowInstructor) {
      return {
        role: 'instructor',
        scope: 'instructor_courses',
        scopeOwnerId: user.sub,
        resolvedUserIds: null,
        resolvedCourseIds: await this.instructorCourses(m, user.sub),
      };
    }
    throw this.forbidden();
  }

  /** Manager direct reports: users whose manager_id = the caller. */
  async directReports(m: EntityManager, managerId: string): Promise<string[]> {
    const rows = await m.query(
      `SELECT id FROM users WHERE manager_id = $1 AND deleted_at IS NULL`,
      [managerId],
    );
    return rows.map((r: { id: string }) => r.id);
  }

  /** Instructor courses: owned or collaborated. */
  async instructorCourses(m: EntityManager, userId: string): Promise<string[]> {
    const rows = await m.query(
      `SELECT id FROM courses WHERE owner_id = $1
       UNION
       SELECT course_id AS id FROM course_collaborators WHERE user_id = $1`,
      [userId],
    );
    return rows.map((r: { id: string }) => r.id);
  }

  /** Assert a manager may view a specific user (direct report). */
  async assertManagerCanSeeUser(m: EntityManager, managerId: string, userId: string): Promise<boolean> {
    const rows = await m.query(
      `SELECT 1 FROM users WHERE id = $1 AND manager_id = $2 AND deleted_at IS NULL`,
      [userId, managerId],
    );
    return rows.length > 0;
  }

  private forbidden() {
    return new ForbiddenException({ error: { code: 'forbidden', message: 'You do not have access to this resource.' } });
  }
}
