import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService } from './scope.service';
import { AdminEnrolmentsService } from '../enrolments/admin-enrolments.service';
export declare class MyTeamService {
    private readonly tenantDb;
    private readonly scopeSvc;
    private readonly enrolments;
    constructor(tenantDb: TenantDataSourceService, scopeSvc: ScopeService, enrolments: AdminEnrolmentsService);
    dashboard(user: AccessTokenPayload): Promise<{
        team_size: number;
        avg_completion_percent: number;
        overdue_learner_count: any;
        due_next_7_days_count: any;
        recently_completed_14d_count: any;
        recently_completed: any;
        overdue_learners: any;
        scope: string;
        computed_at: string;
    }>;
    private emptyDashboard;
    roster(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    directReports(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    enrolCourses(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    private assertEnrollable;
    private assignBody;
    enrolTeamDryRun(user: AccessTokenPayload, body: Record<string, unknown>): Promise<Record<string, unknown>>;
    enrolTeam(user: AccessTokenPayload, body: Record<string, unknown>, idempotencyKey?: string): Promise<unknown>;
    private coverUrl;
}
