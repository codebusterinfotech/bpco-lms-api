// src/modules/courses/dto/quiz.dto.ts
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * OP160 step 11: the ten quiz settings (see quiz-settings.ts). A quiz's configuration and the
 * workspace Quiz defaults take the same fields with the same checks.
 */
export class QuizSettingsDto {
  @IsOptional() @IsInt() @Min(1) @Max(100) pass_mark_percent?: number;
  @IsOptional() @IsBoolean() randomise_question_order?: boolean;
  @IsOptional() @IsBoolean() randomise_option_order?: boolean;
  @IsOptional() @IsInt() @Min(0) max_attempts?: number | null;
  @IsOptional() @IsInt() @Min(0) cooldown_hours?: number | null;
  @IsOptional() @IsInt() @Min(0) time_limit_minutes?: number | null;
  @IsOptional() @IsIn(['always', 'never', 'only_after_pass']) show_correct_answers?: string;
  @IsOptional() @IsBoolean() show_explanations?: boolean;
  @IsOptional() @IsIn(['one', 'all']) questions_per_screen?: string;
  @IsOptional() @IsBoolean() allow_retake_after_pass?: boolean;
}

export class UpdateQuizDto extends QuizSettingsDto {
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() instructions?: string | null;
}

export class QuestionOptionDto {
  /** OP153: the option's id when it already exists, so saving keeps it (old answers point at it). */
  @IsOptional() @IsUUID() id?: string;
  @IsString() option_text: string;
  @IsOptional() @IsBoolean() is_correct?: boolean;
}

export class UpsertQuestionDto {
  @IsIn(['single_choice', 'multiple_choice', 'true_false']) question_type: string;
  @IsString() question_text: string;
  @IsOptional() @IsString() explanation?: string | null;
  // OP154: the points field on the screen goes up to 100; the API now says the same.
  @IsOptional() @IsInt() @Min(1) @Max(100) points?: number;
  @IsOptional() @IsBoolean() partial_credit_enabled?: boolean;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  options?: QuestionOptionDto[];
}

export class ReorderQuestionsDto {
  @IsArray() @IsString({ each: true }) order: string[];
}
