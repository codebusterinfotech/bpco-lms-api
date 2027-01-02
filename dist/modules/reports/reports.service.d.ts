import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService } from './scope.service';
export declare class ReportsService {
    private readonly tenantDb;
    private readonly scopeSvc;
    constructor(tenantDb: TenantDataSourceService, scopeSvc: ScopeService);
    private page;
    private scopeSql;
    private sortClause;
    private paginated;
    complianceSnapshot(user: AccessTokenPayload): Promise<{
        overdue_count: any;
        due_next_7_days_count: any;
        departments_at_risk_count: any;
        scope: import("./scope.service").ScopeName;
        computed_at: string;
    }>;
    learnerProgress(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: unknown[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: import("./scope.service").ScopeName;
        filters_echoed: Record<string, unknown>;
    }>;
    departmentSummary(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: unknown[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: import("./scope.service").ScopeName;
        filters_echoed: Record<string, unknown>;
    }>;
    overdueAtRisk(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: unknown[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: import("./scope.service").ScopeName;
        filters_echoed: Record<string, unknown>;
    }>;
    quizPerformance(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: unknown[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: import("./scope.service").ScopeName;
        filters_echoed: Record<string, unknown>;
    }>;
}
