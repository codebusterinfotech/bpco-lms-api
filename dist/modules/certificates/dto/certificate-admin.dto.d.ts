export declare class UpdateCertificateTemplateDto {
    title?: string;
    subtitle?: string | null;
    secondary_line?: string | null;
    primary_color_hex?: string;
    default_signatory_id?: string;
}
export declare class UpdateSignatoryDto {
    full_name?: string;
    designation?: string;
    is_default?: boolean;
}
export declare class CreateSignatoryDto {
    full_name: string;
    designation: string;
    is_default?: boolean;
}
export declare class ReissueCertificateDto {
    reason: string;
    notify_learner?: boolean;
}
export declare class RevokeCertificateDto {
    reason: string;
}
export declare class CertIssuanceFiltersDto {
    page?: number;
    page_size?: number;
    sort?: string;
    date_from?: string;
    date_to?: string;
    status?: string;
    search?: string;
    course_id?: string;
    department_id?: string;
    signatory_id?: string;
}
export declare class CertIssuanceExportDto {
    filters?: CertIssuanceFiltersDto;
}
