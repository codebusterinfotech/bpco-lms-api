// src/common/decorators/course-access.decorator.ts
import { SetMetadata } from '@nestjs/common';

/** How to resolve the owning course id from the request route params. */
export type CourseAccessSource = 'course' | 'module' | 'lesson' | 'quiz';

export interface CourseAccessConfig {
  /** Which entity the `:param` route segment identifies. Default 'course'. */
  source?: CourseAccessSource;
  /** Route param holding the id. Default 'id'. */
  param?: string;
}

export const COURSE_ACCESS_KEY = 'course_access';

/**
 * Marks an endpoint as course-scoped (scope §7). The CourseAccessGuard resolves
 * the owning course from the route param and enforces:
 *   tenant_admin → any course; instructor → own or collaborator; else 403.
 * The resolved course id is stashed on `req.courseId` for downstream services.
 */
export const CourseAccess = (config: CourseAccessConfig = {}) =>
  SetMetadata(COURSE_ACCESS_KEY, {
    source: config.source ?? 'course',
    param: config.param ?? 'id',
  } satisfies Required<CourseAccessConfig>);
