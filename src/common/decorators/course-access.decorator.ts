// src/common/decorators/course-access.decorator.ts
import { ExecutionContext, SetMetadata, createParamDecorator } from '@nestjs/common';

/** How to resolve the owning course id from the request route params. */
export type CourseAccessSource = 'course' | 'module' | 'lesson' | 'quiz';

/** The caller's place on the course, set by CourseAccessGuard (OP188). */
export type CourseRole = 'admin' | 'owner' | 'collaborator';

export interface CourseAccessConfig {
  /** Which entity the `:param` route segment identifies. Default 'course'. */
  source?: CourseAccessSource;
  /** Route param holding the id. Default 'id'. */
  param?: string;
  /**
   * OP188 (DEC-218 Q4): only the course owner or a workspace admin, never a collaborator
   * (publish, archive, unarchive). Default false.
   */
  ownerOnly?: boolean;
}

export const COURSE_ACCESS_KEY = 'course_access';

/**
 * Marks an endpoint as course-scoped (scope §7). The CourseAccessGuard resolves
 * the owning course from the route param and enforces:
 *   tenant_admin → any course; instructor → own or collaborator; else 403.
 * With ownerOnly, a collaborator is refused (course_owner_only).
 * The resolved course id is stashed on `req.courseId`, the caller's role on `req.courseRole`.
 */
export const CourseAccess = (config: CourseAccessConfig = {}) =>
  SetMetadata(COURSE_ACCESS_KEY, {
    source: config.source ?? 'course',
    param: config.param ?? 'id',
    ownerOnly: config.ownerOnly ?? false,
  } satisfies Required<CourseAccessConfig>);

/** The caller's role on the course of a @CourseAccess route (OP188). */
export const CurrentCourseRole = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): CourseRole => ctx.switchToHttp().getRequest().courseRole,
);
