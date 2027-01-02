import { EntityManager } from 'typeorm';
import { AccessTokenPayload } from '../auth/auth.constants';
export type ScopeName = 'tenant' | 'manager_team' | 'instructor_courses';
export interface RequestScope {
    role: 'tenant_admin' | 'manager' | 'instructor';
    scope: ScopeName;
    scopeOwnerId: string | null;
    resolvedUserIds: string[] | null;
    resolvedCourseIds: string[] | null;
}
export declare class ScopeService {
    resolve(m: EntityManager, user: AccessTokenPayload, opts?: {
        prefer?: 'tenant' | 'manager';
        allowInstructor?: boolean;
        adminOnly?: boolean;
    }): Promise<RequestScope>;
    directReports(m: EntityManager, managerId: string): Promise<string[]>;
    instructorCourses(m: EntityManager, userId: string): Promise<string[]>;
    assertManagerCanSeeUser(m: EntityManager, managerId: string, userId: string): Promise<boolean>;
    private forbidden;
}
