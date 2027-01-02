import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { CertificatePdfService } from './certificate-pdf.service';
import { UploadLimitsService } from '../workspace/upload-limits.service';
import { CertificateRequestsService } from './certificate-requests.service';
import { CertificateRetryService } from './certificate-retry.service';
import { AuditService } from '../../common/services/audit.service';
export declare class CertificateAdminService {
    private readonly tenantDb;
    private readonly pdf;
    private readonly requests;
    private readonly retry;
    private readonly uploadLimits;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, pdf: CertificatePdfService, requests: CertificateRequestsService, retry: CertificateRetryService, uploadLimits: UploadLimitsService, audit: AuditService);
    private changed;
    private signatoryName;
    private assertEnabled;
    getTemplate(): Promise<{
        id: any;
        title: any;
        subtitle: any;
        secondary_line: any;
        default_signatory: {
            id: any;
            full_name: any;
            designation: any;
            has_signature: boolean;
        } | null;
        logo_url: string | null;
        primary_color_hex: any;
        version: any;
        preview_url_hint: string;
        updated_at: string | null;
    }>;
    timeZone(): Promise<string>;
    brandingLogoKey(): Promise<string | null>;
    private templateDto;
    defaultSignatureKey(): Promise<string | null>;
    patchTemplate(body: Record<string, unknown>): Promise<{
        id: any;
        title: any;
        subtitle: any;
        secondary_line: any;
        default_signatory: {
            id: any;
            full_name: any;
            designation: any;
            has_signature: boolean;
        } | null;
        logo_url: string | null;
        primary_color_hex: any;
        version: any;
        preview_url_hint: string;
        updated_at: string | null;
    }>;
    waitingSummary(): Promise<{
        waiting: number;
        failed: number;
        issuing: boolean;
    }>;
    listSignatories(includeArchived: boolean): Promise<{
        signatories: any;
    }>;
    private sigDto;
    createSignatory(body: Record<string, unknown>): Promise<{
        id: unknown;
        full_name: unknown;
        designation: unknown;
        has_signature: boolean;
        signature_url: string | null;
        is_default: boolean;
        archived_at: string | null;
        referenced_by_courses_count: number;
        issued_certificates_count: number;
    }>;
    patchSignatory(id: string, body: Record<string, unknown>): Promise<{
        id: unknown;
        full_name: unknown;
        designation: unknown;
        has_signature: boolean;
        signature_url: string | null;
        is_default: boolean;
        archived_at: string | null;
        referenced_by_courses_count: number;
        issued_certificates_count: number;
    }>;
    uploadSignature(id: string, file: {
        buffer: Buffer;
        mimetype: string;
        size: number;
    } | undefined): Promise<{
        id: string;
        signature_url: string;
        uploaded_at: string;
    }>;
    signatureImage(id: string): Promise<Buffer>;
    archiveSignatory(id: string): Promise<{
        id: string;
        archived_at: string;
        affected_course_overrides: any;
    }>;
    private assertNotDuplicate;
    private sigDtoWithCounts;
}
