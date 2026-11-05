// src/modules/courses/dto/lesson.dto.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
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
  Max,
} from 'class-validator';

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

export const COMPLETION_CRITERIA = ['mark_complete', 'quiz_passed'] as const;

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

  @ApiPropertyOptional({ enum: COMPLETION_CRITERIA })
  @IsOptional()
  @IsIn(COMPLETION_CRITERIA)
  completion_criteria?: (typeof COMPLETION_CRITERIA)[number];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  unlock_offset_days?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601()
  unlock_absolute_at?: string | null;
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

  @ApiPropertyOptional({ enum: COMPLETION_CRITERIA })
  @IsOptional()
  @IsIn(COMPLETION_CRITERIA)
  completion_criteria?: (typeof COMPLETION_CRITERIA)[number];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  unlock_offset_days?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601()
  unlock_absolute_at?: string | null;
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
