// src/modules/certificates/dto/certificate-admin.dto.ts
import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';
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
