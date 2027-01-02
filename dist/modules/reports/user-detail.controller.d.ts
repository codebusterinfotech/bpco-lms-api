import { AccessTokenPayload } from '../auth/auth.constants';
import { UserDetailService } from './user-detail.service';
export declare class UserDetailController {
    private readonly svc;
    constructor(svc: UserDetailService);
    profile(userId: string, u: AccessTokenPayload): Promise<{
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
    enrolments(userId: string, u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    quizHistory(userId: string, u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
        scope: string;
    }>;
    activity(userId: string, u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        sessions: any;
        recent_lessons: any;
        scope: string;
    }>;
}
