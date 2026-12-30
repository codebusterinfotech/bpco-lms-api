import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export const DRIP_MODES = [
  'free',
  'sequential_lesson',
  'sequential_module',
  'scheduled',
  'scheduled_and_sequential',
] as const;
// LF4 (DEC-105): only the options the lock rules use. "Whole course" and "Days after a start date"
// had nowhere to store their value, so they are not accepted.
export const SCHEDULE_GRANULARITIES = ['module', 'lesson'] as const;
export const SCHEDULE_DATE_MODES = ['relative_enrolment', 'absolute'] as const;
export const RE_ENROLMENT_POLICIES = ['auto_renew', 'notify_only', 'none'] as const;
/** SEC69: after a cancel or expiry: completed lessons only (default), all lessons read-only, or none. */
export const CLOSED_ACCESS_MODES = ['completed_only', 'all', 'none'] as const;
/** SW24: the genders a course can be marked for, in the order they are given back. */
export const AUDIENCE_GENDERS = ['male', 'female'] as const;
// OP155 + OP185: a certificate is given on course completion when issues_certificate is on.
// The old certificate_trigger, its quiz options and the course/certificate quiz are gone.

export class CreateCourseDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(240)
  short_description!: string;

  // LF82 (user 2026-11-22): every course has a category, from create to publish.
  @ApiProperty()
  @IsUUID('all', { message: 'Choose a category for the course.' })
  category_id!: string;

  // LF43: the admin may choose the slug in the New course dialog. Cleaned and checked like an
  // update; when left out it is made from the title.
  @ApiPropertyOptional({ description: 'Optional; made from the title when left out' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  slug?: string;
}

export class UpdateCourseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  short_description?: string;

  @ApiPropertyOptional({ description: 'TipTap HTML; sanitized server-side' })
  @IsOptional()
  @IsString()
  full_description?: string;

  @ApiPropertyOptional({ description: 'Cover image: Bunny storage key, absolute URL, or data URL' })
  @IsOptional()
  @IsString()
  cover_image_url?: string | null;

  @ApiPropertyOptional({ description: 'Square thumbnail: Bunny storage key, absolute URL, or data URL' })
  @IsOptional()
  @IsString()
  thumbnail_url?: string | null;

  // LF82: may be left out, but never cleared (null fails IsUUID).
  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsUUID('all', { message: 'Choose a category for the course.' })
  category_id?: string;

  @ApiPropertyOptional({ description: 'Editable only while status=draft' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  slug?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  estimated_duration_minutes?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  default_due_date_offset_days?: number | null;

  // OP178: at least 1 day; empty (null) means a completion never expires.
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'Validity period must be at least 1 day. Leave it empty if a completion should never expire.' })
  validity_period_days?: number | null;

  @ApiPropertyOptional({ enum: RE_ENROLMENT_POLICIES })
  @IsOptional()
  @IsIn(RE_ENROLMENT_POLICIES)
  re_enrolment_policy?: (typeof RE_ENROLMENT_POLICIES)[number];

  @ApiPropertyOptional({ enum: CLOSED_ACCESS_MODES })
  @IsOptional()
  @IsIn(CLOSED_ACCESS_MODES)
  closed_access?: (typeof CLOSED_ACCESS_MODES)[number];

  @ApiPropertyOptional({ enum: DRIP_MODES })
  @IsOptional()
  @IsIn(DRIP_MODES)
  drip_mode?: (typeof DRIP_MODES)[number];

  @ApiPropertyOptional({ enum: SCHEDULE_GRANULARITIES, nullable: true })
  @IsOptional()
  @IsIn(SCHEDULE_GRANULARITIES)
  schedule_granularity?: (typeof SCHEDULE_GRANULARITIES)[number] | null;

  @ApiPropertyOptional({ enum: SCHEDULE_DATE_MODES, nullable: true })
  @IsOptional()
  @IsIn(SCHEDULE_DATE_MODES)
  schedule_date_mode?: (typeof SCHEDULE_DATE_MODES)[number] | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  signatory_name_override?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  signatory_title_override?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  signatory_image_url_override?: string | null;

  // M6 course-completion certificate config.
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  issues_certificate?: boolean;

  /**
   * OP197: sent with issues_certificate: true after the admin confirmed that learners who
   * already completed get their certificate now. Without it, turning the switch on is
   * refused while such learners exist (409 certificates_need_confirm).
   */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  issue_to_completed?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  certificate_template_override_title?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  certificate_template_override_subtitle?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  certificate_signatory_override_id?: string | null;

  // SW24: who the course is for. A sent list takes the place of the stored one; an empty list
  // means everyone. Left out = unchanged; null is refused (it is not a list).
  @ApiPropertyOptional({ type: [Number], description: 'Ids of the designations the course is for: their people get it (SW61); [] = nobody by a tick' })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(1000)
  @IsInt({ each: true })
  audience_designation_ids?: number[];

  @ApiPropertyOptional({ enum: AUDIENCE_GENDERS, isArray: true, description: 'The genders the course is for; [] = nobody by a tick (SW64)' })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayUnique()
  @IsIn(AUDIENCE_GENDERS, { each: true })
  audience_genders?: (typeof AUDIENCE_GENDERS)[number][];
}

export class ArchiveCourseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReassignOwnerDto {
  @IsUUID()
  owner_id!: string;
}

export class AddCollaboratorDto {
  @IsUUID()
  user_id!: string;
}

export const DESTRUCTIVE_ACTIONS = [
  'delete_module',
  'delete_lesson',
  'edit_quiz_question',
  'edit_quiz_pass_mark',
  'replace_video',
] as const;

export class DestructiveImpactDto {
  @IsIn(DESTRUCTIVE_ACTIONS)
  action!: (typeof DESTRUCTIVE_ACTIONS)[number];

  @IsUUID()
  target_id!: string;
}

export class CourseListQueryDto {
  @ApiPropertyOptional({ enum: ['draft', 'published', 'archived', 'all'] })
  @IsOptional()
  @IsIn(['draft', 'published', 'archived', 'all'])
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  category_id?: string;

  @ApiPropertyOptional({ description: 'Tenant Admin only; ignored for Instructor' })
  @IsOptional()
  @IsUUID()
  owner_id?: string;

  @ApiPropertyOptional({ enum: ['created_at_desc', 'updated_at_desc', 'title_asc', 'sort_order_asc'] })
  @IsOptional()
  @IsIn(['created_at_desc', 'updated_at_desc', 'title_asc', 'sort_order_asc'])
  sort?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  limit?: string;
}

/** OP140: PATCH /admin/courses/reorder, the course ids in their new order (drag-to-reorder). */
export class ReorderCoursesDto {
  @IsArray()
  @IsUUID('all', { each: true, message: 'order must list course ids.' })
  order!: string[];
}
