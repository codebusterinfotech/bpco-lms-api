// src/common/guards/course-access.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EntityManager } from 'typeorm';
import {
  COURSE_ACCESS_KEY,
  CourseAccessSource,
} from '../decorators/course-access.decorator';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../../modules/auth/auth.constants';

const SOURCE_SQL: Record<CourseAccessSource, string> = {
  course: 'SELECT id AS course_id FROM courses WHERE id = $1',
  module: 'SELECT course_id FROM modules WHERE id = $1',
  lesson: 'SELECT course_id FROM lessons WHERE id = $1',
  quiz: 'SELECT course_id FROM quizzes WHERE id = $1',
};

/**
 * Enforces course authoring access (scope §7). Runs after JwtAuthGuard, so
 * `req.user` is populated. Resolves the owning course id (via the metadata set
 * by @CourseAccess) and allows tenant admins unconditionally, instructors only
 * for courses they own or collaborate on. Stashes `req.courseId` for services.
 */
@Injectable()
export class CourseAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantDb: TenantDataSourceService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<{
      source: CourseAccessSource;
      param: string;
    }>(COURSE_ACCESS_KEY, [ctx.getHandler(), ctx.getClass()]);
    // No @CourseAccess on this handler → guard is a no-op.
    if (!meta) return true;

    const req = ctx.switchToHttp().getRequest();
    const user = req.user as AccessTokenPayload | undefined;
    if (!user) throw new ForbiddenException();

    const paramValue = req.params?.[meta.param];
    if (!paramValue) throw new NotFoundException();

    const courseId = await this.tenantDb.runInTenant(async (m) =>
      this.resolveAndAuthorize(m, meta.source, paramValue, user),
    );
    req.courseId = courseId;
    return true;
  }

  private async resolveAndAuthorize(
    m: EntityManager,
    source: CourseAccessSource,
    paramValue: string,
    user: AccessTokenPayload,
  ): Promise<string> {
    const rows: Array<{ course_id: string }> = await m.query(
      SOURCE_SQL[source],
      [paramValue],
    );
    // Hidden behind 404 whether the row is missing or out of the user's scope.
    if (rows.length === 0) throw new NotFoundException();
    const courseId = rows[0].course_id;

    const roles = user.roles ?? [];
    if (roles.includes('tenant_admin')) return courseId;
    if (roles.includes('instructor')) {
      const owned: Array<{ id: string }> = await m.query(
        `SELECT id FROM courses WHERE id = $1 AND owner_id = $2`,
        [courseId, user.sub],
      );
      if (owned.length > 0) return courseId;
      const collab: Array<{ id: string }> = await m.query(
        `SELECT id FROM course_collaborators WHERE course_id = $1 AND user_id = $2`,
        [courseId, user.sub],
      );
      if (collab.length > 0) return courseId;
    }

    throw new ForbiddenException();
  }
}
