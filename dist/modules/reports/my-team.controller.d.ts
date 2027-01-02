import { AccessTokenPayload } from '../auth/auth.constants';
import { MyTeamService } from './my-team.service';
import { ManagerEnrolDto } from './dto/manager-enrol.dto';
export declare class MyTeamController {
    private readonly svc;
    constructor(svc: MyTeamService);
    dashboard(u: AccessTokenPayload): Promise<{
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
    directReports(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    roster(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    enrolCourses(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    enrolTeamDryRun(u: AccessTokenPayload, body: ManagerEnrolDto): Promise<Record<string, unknown>>;
    enrolTeam(u: AccessTokenPayload, body: ManagerEnrolDto, idempotencyKey?: string): Promise<unknown>;
}
