// src/modules/courses/dto/module.dto.ts
//
// NOTE: `is_required` and `completion_rule_override` are declared so the UI's
// requests validate (global ValidationPipe forbids non-whitelisted fields), but
// neither is a column on `modules` in the current schema, so they are NOT
// persisted. Responses echo documented defaults. Add schema-delta columns to
// make them real.
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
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
  unlock_offset_days?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601()
  unlock_absolute_at?: string | null;

  // --- not persisted (no column) — accepted to keep the UI contract ---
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
