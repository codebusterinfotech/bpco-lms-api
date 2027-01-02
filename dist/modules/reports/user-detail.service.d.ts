import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService } from './scope.service';
export declare class UserDetailService {
    private readonly tenantDb;
    private readonly scopeSvc;
    constructor(tenantDb: TenantDataSourceService, scopeSvc: ScopeService);
    private assertVisible;
    private page;
    profile(userId: string, user: AccessTokenPayload): Promise<{
        id: any;
        name: any;
        email: string;
        status: any;
        designation: any;
        department: {
            id: any;
            name: any;
        } | null;
        manager: {
            id: any;
            name: any;
        } | null;
        roles: any;
        lastLoginAt: string | null;
        lastLoginCountry: any;
        createdAt: string | null;
        scope: string;
    }>;
    enrolments(userId: string, user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    quizHistory(userId: string, user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    activity(userId: string, user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        sessions: any;
        recent_lessons: any;
        scope: string;
    }>;
    private positionSummary;
    private mmss;
    private iso;
    private notFound;
}
