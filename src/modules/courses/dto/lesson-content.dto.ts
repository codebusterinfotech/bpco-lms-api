// src/modules/courses/dto/lesson-content.dto.ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsNumber,
  IsUUID,
  ValidateIf,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';

export class UpdateTextDto {
  @ApiPropertyOptional({ description: 'TipTap HTML; sanitized server-side' })
  @IsOptional()
  @IsString()
  content_html?: string;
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

  /** OP182: the length the admin's editor read from YouTube's own player (no Google key). */
  @ApiPropertyOptional({ minimum: 1, maximum: 86400 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(86400)
  duration_seconds?: number;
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

// OP140: lesson settings PATCH bodies, as the lesson editor sends them. Numbers are clamped by
// the service as before; null clears a minimum. Yes/no and text fields must arrive as such.

/** A field that may be left out, but not sent as null. */
const present = ValidateIf((_o, v) => v !== undefined);

export class UpdateVideoSettingsDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  min_watch_percent!: number;
}

export class UpdateAudioSettingsDto {
  @present
  @IsNumber({ allowNaN: false, allowInfinity: false })
  min_listen_percent?: number;

  /** A data URL of the poster image; null removes it. Size is checked by the service. */
  @IsOptional()
  @RawValue()
  @IsString()
  thumbnail_url?: string | null;
}

export class UpdatePdfSettingsDto {
  @RawValue()
  @IsBoolean()
  auto_complete_on_last_page!: boolean;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  min_pages_read?: number | null;
}

export class UpdateGalleryDto {
  @present
  @IsArray()
  @IsUUID('all', { each: true, message: 'order must list image ids.' })
  order?: string[];

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  min_images_viewed?: number | null;
}

export class UpdateGalleryImageDto {
  /** null or empty clears it; the service trims and keeps 500 characters. */
  @IsOptional()
  @RawValue()
  @IsString()
  caption!: string | null;
}

/**
 * OP140 part 3: POST /admin/lessons/:id/video/tus-ticket. Size and type stay optional here so the
 * controller keeps its own clear messages (size missing, not a video, too large).
 */
export class VideoTusTicketDto {
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  size_bytes?: number;

  @IsOptional()
  @RawValue()
  @IsString()
  @MaxLength(100)
  content_type?: string;
}

/** POST /admin/lessons/:id/video/finalize. The video id is the Bunny Stream GUID from the ticket (SEC43). */
export class FinalizeVideoDto {
  @IsUUID('all', { message: 'video_id must be the id of the uploaded video.' })
  video_id!: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  size_bytes?: number;
}
