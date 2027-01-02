import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ReportsService } from './reports.service';
import { NotificationService } from '../notifications/notification.service';
import { AuditService } from '../../common/services/audit.service';
export declare function cleanExportFilters(raw: unknown): Record<string, unknown>;
export declare class ReportExportService {
    private readonly tenantDb;
    private readonly reports;
    private readonly notifications;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, reports: ReportsService, notifications: NotificationService, audit: AuditService);
    private iso;
    private serialize;
    create(user: AccessTokenPayload, reportType: string, rawFilters: Record<string, unknown>): Promise<{
        id: string;
        report_type: string;
        status: string;
        row_count: number | null;
        file_size_bytes: number | null;
        truncated: boolean;
        requested_at: string | null;
        completed_at: string | null;
        expires_at: string | null;
        filename: string | null;
        error_code: string | null;
        error_message: string | null;
    }>;
    private generate;
    list(user: AccessTokenPayload): Promise<{
        data: any;
    }>;
    private ownExport;
    get(user: AccessTokenPayload, id: string): Promise<{
        id: string;
        report_type: string;
        status: string;
        row_count: number | null;
        file_size_bytes: number | null;
        truncated: boolean;
        requested_at: string | null;
        completed_at: string | null;
        expires_at: string | null;
        filename: string | null;
        error_code: string | null;
        error_message: string | null;
    }>;
    download(user: AccessTokenPayload, id: string): Promise<{
        download_url: string;
        filename: unknown;
    }>;
    file(user: AccessTokenPayload, id: string): Promise<{
        buffer: Buffer;
        filename: string;
    }>;
    private expireStale;
}
