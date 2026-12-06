// src/modules/courses/dto/module.dto.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  Min,
  IsIn,
  IsInt,
  IsString,
  Matches,
  IsBoolean,
  MaxLength,
  MinLength,
  IsOptional,
  Max,
} from 'class-validator';

export class CreateModuleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sort_order?: number;
}

export class UpdateModuleDto {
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

  @ApiPropertyOptional({ description: 'Not persisted in M3 schema (no column).' })
  @IsOptional()
  @IsBoolean()
  is_required?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['manual', 'all_lessons', 'quiz_pass'],
    description: 'Not persisted in M3 schema (no column).',
  })
  @IsOptional()
  @IsIn(['manual', 'all_lessons', 'quiz_pass'])
  completion_rule_override?: string | null;
}

export class ReorderModulesDto {
  @IsString({ each: true })
  module_ids!: string[];
}
