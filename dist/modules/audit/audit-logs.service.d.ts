import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { ScopeService } from '../reports/scope.service';
import { AuditLogsQueryDto, SignInEventsQueryDto } from './audit-logs.dto';
export declare function maskSecrets(value: unknown): unknown;
export type AuditViewer = {
    sub: string;
    roles: string[];
} | null;
export declare class AuditLogsService {
    private readonly tenantDb;
    private readonly scope;
    constructor(tenantDb: TenantDataSourceService, scope: ScopeService);
    list(query: AuditLogsQueryDto, viewer: AuditViewer): Promise<{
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
    listSignIns(query: SignInEventsQueryDto, viewer: AuditViewer): Promise<{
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
    changes(schema: string, query: AuditLogsQueryDto, viewer: AuditViewer): Promise<{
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
    signIns(schema: string, query: SignInEventsQueryDto, viewer: AuditViewer): Promise<{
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
    platformSignIns(query: SignInEventsQueryDto): Promise<{
        data: {
            device: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: any;
            total_pages: number;
        };
    }>;
    private forbidden;
}
