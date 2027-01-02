export type CourseAccessSource = 'course' | 'module' | 'lesson' | 'quiz';
export type CourseRole = 'admin' | 'owner' | 'collaborator';
export interface CourseAccessConfig {
    source?: CourseAccessSource;
    param?: string;
    ownerOnly?: boolean;
}
export declare const COURSE_ACCESS_KEY = "course_access";
export declare const CourseAccess: (config?: CourseAccessConfig) => import("@nestjs/common").CustomDecorator<string>;
export declare const CurrentCourseRole: (...dataOrPipes: unknown[]) => ParameterDecorator;
