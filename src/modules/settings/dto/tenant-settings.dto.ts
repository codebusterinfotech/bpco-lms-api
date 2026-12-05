// src/modules/settings/dto/tenant-settings.dto.ts
import { IsBoolean, IsNumber, IsObject, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { QuizSettingsDto } from '../../courses/dto/quiz.dto';
import { RawValue } from '../../../common/decorators/raw-value.decorator';

/** A field that may be left out, but not sent as null. */
const present = ValidateIf((_o, v) => v !== undefined);

/**
 * OP140: PATCH /admin/tenant-settings, one setting per save from the settings page. The service
 * keeps its own range check and message for the days. Unknown fields are refused.
 */
export class UpdateTenantSettingsDto {
  @present @RawValue() @IsBoolean() allow_lesson_delete_with_progress?: boolean;
  @present @RawValue() @IsBoolean() require_admin_2fa?: boolean;
  @present @IsNumber({ allowNaN: false, allowInfinity: false }) bunny_video_delete_after_days?: number;
  /** OP160 step 11: workspace Quiz defaults, copied into every new quiz. Only the fields sent change. */
  @present @IsObject() @ValidateNested() @Type(() => QuizSettingsDto) quiz_defaults?: QuizSettingsDto;
  /** OP174: the workspace time zone (IANA name); the service refuses names that are not real zones. */
  @present @IsString() @MaxLength(64) time_zone?: string;
}

/** OP174 (batch 7 answer a): the admin app sends its browser's zone after sign-in; saved only while unset. */
export class BrowserTimeZoneDto {
  @IsString() @MaxLength(64) time_zone!: string;
}
