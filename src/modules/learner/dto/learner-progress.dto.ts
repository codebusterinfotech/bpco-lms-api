// src/modules/learner/dto/learner-progress.dto.ts
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsISO8601, IsNumber, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';

const finite = { allowNaN: false, allowInfinity: false };

/**
 * OP140: PATCH /learner/courses/:enrolmentId/lessons/:lessonId/position. Every field any lesson
 * viewer sends (video and audio, PDF, gallery, YouTube, text, external link); each is optional.
 * Numbers may be null: a position the player could not read (NaN) reaches us as null. The
 * service still caps every value against real time and the lesson's length (SEC40, SEC64).
 */
export class SavePositionDto {
  @IsOptional() @IsNumber(finite) time_spent_delta_seconds?: number | null;
  @IsOptional() @IsNumber(finite) position_seconds?: number | null;
  @IsOptional() @IsNumber(finite) max_seen_seconds?: number | null;
  @IsOptional() @IsNumber(finite) played_seconds?: number | null;
  @IsOptional() @IsNumber(finite) last_page?: number | null;
  @IsOptional() @IsNumber(finite) max_page_reached?: number | null;
  @IsOptional() @IsNumber(finite) position?: number | null;
  @IsOptional() @IsNumber(finite) max_seen?: number | null;
  @IsOptional() @IsNumber(finite) max_percent?: number | null;
  @IsOptional() @RawValue() @IsBoolean() scrolled_to_bottom?: boolean;
  @IsOptional() @RawValue() @IsISO8601() link_opened_at?: string;
  @IsOptional() @RawValue() @IsBoolean() link_confirmed?: boolean;
}

export class QuizAnswerDto {
  @IsUUID('all', { message: 'question_id must be a question id.' })
  question_id!: string;

  @IsArray()
  @IsUUID('all', { each: true, message: 'selected_option_ids must list option ids.' })
  selected_option_ids!: string[];
}

/** OP140: PATCH /learner/attempts/:attemptId/answers, as the quiz page sends it. */
export class SaveAnswersDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerDto)
  answers!: QuizAnswerDto[];
}

/** OP140: PATCH /learner/attempts/:attemptId/flag. */
export class FlagQuestionDto {
  @IsUUID('all', { message: 'question_id must be a question id.' })
  question_id!: string;

  @RawValue()
  @IsBoolean()
  flagged!: boolean;
}
