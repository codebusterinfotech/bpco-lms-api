// src/modules/courses/dto/lesson-content.dto.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateTextDto {
  @ApiPropertyOptional({ description: 'TipTap HTML; sanitized server-side' })
  @IsOptional()
  @IsString()
  content_html?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  auto_complete_on_scroll?: boolean;
}

export class PutYoutubeDto {
  @IsString()
  @MaxLength(2048)
  youtube_url!: string;

  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  min_watch_percent?: number | null;
}

export class PutExternalLinkDto {
  @IsString()
  @MaxLength(2048)
  external_url!: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  button_label?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  short_description?: string | null;
}
