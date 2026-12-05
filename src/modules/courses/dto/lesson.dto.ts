// src/modules/courses/dto/lesson.dto.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  Matches,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  Max,
} from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';

export const CONTENT_TYPES = [
  'video',
  'pdf',
  'audio',
  'text',
  'quiz',
  'image_gallery',
  'youtube',
  'external_link',
] as const;

export class CreateLessonDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  description?: string | null;

  @IsIn(CONTENT_TYPES)
  content_type!: (typeof CONTENT_TYPES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sort_order?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  is_required?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  estimated_duration_minutes?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  unlock_offset_days?: number | null;

  /** OP174: a fixed unlock day, 'YYYY-MM-DD'; it opens at 12:00 AM in the workspace time zone. */
  @ApiPropertyOptional({ nullable: true, example: '2026-12-31' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Unlock date must be a date like 2026-12-31.' })
  unlock_date?: string | null;
}

export class UpdateLessonDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  is_required?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  estimated_duration_minutes?: number | null;

  /** OP164: the Completion switch Off (true) = completed when the learner opens it. Not for quizzes. */
  @ApiPropertyOptional()
  @IsOptional()
  @RawValue() // OP140: "yes" must not pass as true
  @IsBoolean()
  complete_on_open?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  unlock_offset_days?: number | null;

  /** OP174: a fixed unlock day, 'YYYY-MM-DD'; it opens at 12:00 AM in the workspace time zone. */
  @ApiPropertyOptional({ nullable: true, example: '2026-12-31' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Unlock date must be a date like 2026-12-31.' })
  unlock_date?: string | null;
}

export class ReorderLessonsDto {
  @IsString({ each: true })
  lesson_ids!: string[];
}

export class MoveLessonDto {
  @IsUUID()
  target_module_id!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sort_order?: number;
}
