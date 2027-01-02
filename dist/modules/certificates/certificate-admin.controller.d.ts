import type { Response } from 'express';
import { AccessTokenPayload } from '../auth/auth.constants';
import { CertificateAdminService } from './certificate-admin.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { CertificatePdfService } from './certificate-pdf.service';
import { CreateSignatoryDto, ReissueCertificateDto, RevokeCertificateDto, UpdateCertificateTemplateDto, UpdateSignatoryDto } from './dto/certificate-admin.dto';
interface MulterFile {
    buffer: Buffer;
    mimetype: string;
    size: number;
    originalname: string;
}
export declare class CertificateAdminController {
    private readonly svc;
    private readonly issuer;
    private readonly pdf;
    constructor(svc: CertificateAdminService, issuer: CertificateIssuerService, pdf: CertificatePdfService);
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
    patchTemplate(body: UpdateCertificateTemplateDto): Promise<{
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
    preview(learner: string | undefined, course: string | undefined, res: Response): Promise<void>;
    waitingSummary(): Promise<{
        waiting: number;
        failed: number;
        issuing: boolean;
    }>;
    listSignatories(includeArchived?: string): Promise<{
        signatories: any;
    }>;
    createSignatory(body: CreateSignatoryDto): Promise<{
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
    patchSignatory(id: string, body: UpdateSignatoryDto): Promise<{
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
    uploadSignature(id: string, file?: MulterFile): Promise<{
        id: string;
        signature_url: string;
        uploaded_at: string;
    }>;
    signature(id: string, res: Response): Promise<void>;
    archiveSignatory(id: string): Promise<{
        id: string;
        archived_at: string;
        affected_course_overrides: any;
    }>;
    reissue(id: string, body: ReissueCertificateDto): Promise<{
        certificate_id_text: any;
        reissue_count: any;
        last_reissued_at: string | null;
        new_learner_name_snapshot: any;
        new_signatory_snapshot: {
            full_name: any;
            designation: any;
        };
        pdf_status: string;
    }>;
    revoke(id: string, body: RevokeCertificateDto, u: AccessTokenPayload): Promise<{
        id: any;
        certificate_id_text: any;
        status: string;
        revoked_at: string;
        revoked_by: string;
        revocation_reason: string;
    }>;
}
export {};
