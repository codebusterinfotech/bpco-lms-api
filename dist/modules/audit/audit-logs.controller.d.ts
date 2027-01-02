import { AccessTokenPayload } from '../auth/auth.constants';
import { AuditLogsQueryDto, SignInEventsQueryDto } from './audit-logs.dto';
import { AuditLogsService } from './audit-logs.service';
export declare class AuditLogsController {
    private readonly svc;
    constructor(svc: AuditLogsService);
    list(query: AuditLogsQueryDto, u: AccessTokenPayload): Promise<{
        data: {
            ip_address?: unknown;
            actor_email: string | null;
            before_value: unknown;
            after_value: unknown;
            details: unknown;
            device: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: any;
            total_pages: number;
        };
        scope_empty: boolean;
    }>;
    signIns(query: SignInEventsQueryDto, u: AccessTokenPayload): Promise<{
        data: {
            ip_address?: unknown;
            details: unknown;
            device: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: any;
            total_pages: number;
        };
        scope_empty: boolean;
    }>;
}
