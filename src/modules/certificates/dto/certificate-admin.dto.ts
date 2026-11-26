// src/modules/certificates/dto/certificate-admin.dto.ts
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';

/** A field that may be left out, but not sent as null. */
const present = ValidateIf((_o, v) => v !== undefined);

/**
 * OP140: PATCH /admin/certificate-templates, as the certificate settings page sends it.
 * The service still trims and checks lengths for its own messages. `logo_url` is no longer
 * taken: the certificate logo comes from the workspace branding (tenant settings).
 */
export class UpdateCertificateTemplateDto {
  @present
  @RawValue()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @RawValue()
  @IsString()
  @MaxLength(200)
  subtitle?: string | null;

  @IsOptional()
  @RawValue()
  @IsString()
  @MaxLength(200)
  secondary_line?: string | null;

  @present
  @RawValue()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, { message: 'primary_color_hex must be #RRGGBB.' })
  primary_color_hex?: string;

  @present
  @IsUUID('all', { message: 'default_signatory_id must be a signatory id.' })
  default_signatory_id?: string;
}

/** OP140: PATCH /admin/certificate-signatories/:id, as the signatory window and the settings page send it. */
export class UpdateSignatoryDto {
  @present
  @RawValue()
  @IsString()
  @MaxLength(120)
  full_name?: string;

  @present
  @RawValue()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @present
  @RawValue()
  @IsBoolean()
  is_default?: boolean;
}

/** OP140 part 3: POST /admin/certificate-signatories, as the signatory window sends it. */
export class CreateSignatoryDto {
  @RawValue()
  @IsString()
  @MaxLength(120)
  full_name!: string;

  @RawValue()
  @IsString()
  @MaxLength(120)
  designation!: string;

  @present
  @RawValue()
  @IsBoolean()
  is_default?: boolean;
}

/** POST /admin/certificates/:id/reissue. The action window allows 1 to 500 characters. */
export class ReissueCertificateDto {
  @RawValue()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;

  @present
  @RawValue()
  @IsBoolean()
  notify_learner?: boolean;
}

/** POST /admin/certificates/:id/revoke. The action window allows 1 to 2000 characters. */
export class RevokeCertificateDto {
  @RawValue()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;
}

/** The certificate issuance report filters, as the report page sends them (list and export). */
export class CertIssuanceFiltersDto {
  @IsOptional() @IsNumber({ allowNaN: false, allowInfinity: false }) page?: number;
  @IsOptional() @IsNumber({ allowNaN: false, allowInfinity: false }) page_size?: number;
  @IsOptional() @RawValue() @IsString() @MaxLength(50) sort?: string;
  @IsOptional() @RawValue() @IsISO8601() date_from?: string;
  @IsOptional() @RawValue() @IsISO8601() date_to?: string;
  @IsOptional() @RawValue() @IsString() @MaxLength(100) status?: string;
  @IsOptional() @RawValue() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsUUID('all', { message: 'course_id must be a course id.' }) course_id?: string;
  @IsOptional() @IsUUID('all', { message: 'department_id must be a department id.' }) department_id?: string;
  @IsOptional() @IsUUID('all', { message: 'signatory_id must be a signatory id.' }) signatory_id?: string;
}

/** POST /admin/reports/certificate-issuance/exports. Before, the filters were stored as sent. */
export class CertIssuanceExportDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CertIssuanceFiltersDto)
  filters?: CertIssuanceFiltersDto;
}
