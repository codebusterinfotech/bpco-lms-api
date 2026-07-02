// src/modules/learner/dto/progress-event.dto.ts
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

/**
 * A single learner progress event (spec §4). Fields are routed to the right
 * lesson_progress columns by the lesson's content type.
 */
export class ProgressEventDto {
  // video / audio
  @IsOptional() @IsInt() @Min(0) positionSeconds?: number;
  @IsOptional() @IsInt() @Min(0) maxSeenSeconds?: number;

  // pdf
  @IsOptional() @IsInt() @Min(1) page?: number;
  @IsOptional() @IsInt() @Min(1) maxPage?: number;

  // gallery (0-indexed)
  @IsOptional() @IsInt() @Min(0) galleryIndex?: number;
  @IsOptional() @IsInt() @Min(0) galleryMaxSeen?: number;

  // text
  @IsOptional() @IsBoolean() scrolledToBottom?: boolean;

  // youtube (0-100)
  @IsOptional() @IsInt() @Min(0) youtubeMaxPercent?: number;

  // external link
  @IsOptional() @IsBoolean() linkVisited?: boolean;

  // time increment for this event
  @IsOptional() @IsInt() @Min(0) timeSpentSeconds?: number;
}
