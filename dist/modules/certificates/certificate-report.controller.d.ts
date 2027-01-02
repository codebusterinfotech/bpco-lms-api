import { AccessTokenPayload } from '../auth/auth.constants';
import { CertificateReportService } from './certificate-report.service';
import { CertIssuanceExportDto } from './dto/certificate-admin.dto';
export declare class CertificateReportController {
    private readonly svc;
    constructor(svc: CertificateReportService);
    list(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: any;
        total: number;
        page: number;
        page_size: number;
        scope: import("../reports/scope.service").ScopeName;
        computed_at: string;
    }>;
    export(u: AccessTokenPayload, body: CertIssuanceExportDto): Promise<{
        export_id: `${string}-${string}-${string}-${string}-${string}`;
        status: string;
        poll_url: string;
    }>;
}
