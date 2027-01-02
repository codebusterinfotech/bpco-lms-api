import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { CertificatePdfService } from './certificate-pdf.service';
import { CertificateIssuerService } from './certificate-issuer.service';
export declare class LearnerCertificatesService {
    private readonly tenantDb;
    private readonly pdf;
    private readonly issuer;
    constructor(tenantDb: TenantDataSourceService, pdf: CertificatePdfService, issuer: CertificateIssuerService);
    list(userId: string, q: Record<string, unknown>): Promise<{
        certificates: any;
        total: any;
        counts_by_status: Record<string, number>;
    }>;
    private dto;
    private fetchOwned;
    download(certId: string, userId: string, roles: string[]): Promise<{
        buffer: Buffer;
        filename: string;
    } | {
        generating: true;
    }>;
    preview(certId: string, userId: string, roles: string[]): Promise<{
        buffer: Buffer;
    } | {
        generating: true;
    }>;
}
