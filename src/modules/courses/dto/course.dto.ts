import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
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
/**
 * OP155 (user 2026-11-27, 1a): a certificate is given on course completion, or not at all.
 * "On quiz pass" / "Both" and the certificate quiz were never on a screen and the issuer ignored
 * them, so they are no longer accepted.
 */
export const CERTIFICATE_TRIGGERS = ['on_completion', 'none'] as const;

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

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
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
  @IsISO8601()
  course_start_date?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  course_cadence_days?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  completion_quiz_id?: string | null;

  @ApiPropertyOptional({ enum: CERTIFICATE_TRIGGERS })
  @IsOptional()
  @IsIn(CERTIFICATE_TRIGGERS)
  certificate_trigger?: (typeof CERTIFICATE_TRIGGERS)[number];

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
  'change_completion_criteria',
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
