import type { Response } from 'express';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ReportsService } from './reports.service';
import { ReportExportService } from './report-export.service';
export declare class ReportsController {
    private readonly svc;
    private readonly exports;
    constructor(svc: ReportsService, exports: ReportExportService);
    compliance(u: AccessTokenPayload): Promise<{
        overdue_count: any;
        due_next_7_days_count: any;
        departments_at_risk_count: any;
        scope: import("./scope.service").ScopeName;
        computed_at: string;
    }>;
    learnerProgress(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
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
    departmentSummary(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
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
    overdueAtRisk(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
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
    quizPerformance(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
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
    listExports(u: AccessTokenPayload): Promise<{
        data: any;
    }>;
    getExport(u: AccessTokenPayload, id: string): Promise<{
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
    downloadExport(u: AccessTokenPayload, id: string): Promise<{
        download_url: string;
        filename: unknown;
    }>;
    fileExport(u: AccessTokenPayload, id: string, res: Response): Promise<void>;
    createExport(u: AccessTokenPayload, reportType: string, filters: Record<string, unknown>): Promise<{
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
}
