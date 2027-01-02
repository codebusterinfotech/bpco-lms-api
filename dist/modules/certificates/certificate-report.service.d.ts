import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService } from '../reports/scope.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { AuditService } from '../../common/services/audit.service';
export declare class CertificateReportService {
    private readonly tenantDb;
    private readonly scopeSvc;
    private readonly issuer;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, scopeSvc: ScopeService, issuer: CertificateIssuerService, audit: AuditService);
    private scopeSql;
    private readonly effStatus;
    private buildWhere;
    private sortSql;
    list(user: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        total: number;
        page: number;
        page_size: number;
        scope: import("../reports/scope.service").ScopeName;
        computed_at: string;
    }>;
    allRows(user: AccessTokenPayload, q: Record<string, unknown>, cap?: number): Promise<{
        truncated: boolean;
        data: any;
    }>;
    createExport(user: AccessTokenPayload, filters: Record<string, unknown>): Promise<{
        export_id: `${string}-${string}-${string}-${string}-${string}`;
        status: string;
        poll_url: string;
    }>;
    private rowDto;
}
