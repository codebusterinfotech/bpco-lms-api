// src/modules/courses/dto/module.dto.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  Min,
  IsIn,
  IsInt,
  IsString,
  IsISO8601,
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

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601()
  unlock_absolute_at?: string | null;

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
