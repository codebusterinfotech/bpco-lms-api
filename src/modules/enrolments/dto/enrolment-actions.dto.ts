// src/modules/enrolments/dto/enrolment-actions.dto.ts
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';
import type { DueDateMode } from '../enrolment-rollup.service';
import { DUE_DATE_MODES, DueDateValueRule } from './due-date.dto';

/** A field that may be left out, but not sent as null. */
const present = ValidateIf((_o, v) => v !== undefined);
const modeMessage = { message: `due_date_mode must be one of: ${DUE_DATE_MODES.join(', ')}.` };

/** Who gets the course: users, departments and cohorts by id. The service still needs at least one. */
export class AssignTargetsDto {
  @present
  @IsArray()
  @IsUUID('all', { each: true, message: 'Every id in targets.user_ids must be a valid id.' })
  user_ids?: string[];

  @present
  @IsArray()
  @IsUUID('all', { each: true, message: 'Every id in targets.department_ids must be a valid id.' })
  department_ids?: string[];

  @present
  @IsArray()
  @IsUUID('all', { each: true, message: 'Every id in targets.cohort_ids must be a valid id.' })
  cohort_ids?: string[];
}

/**
 * OP140 part 3: POST /admin/enrolments and /admin/enrolments/dry-run, as the assign window sends
 * them. `source_type_override` is no longer taken from the body: only the manager wizard route
 * sets it, on the server.
 */
export class AssignEnrolmentDto {
  @IsUUID('all', { message: 'course_id must be a valid course id.' })
  course_id!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => AssignTargetsDto)
  targets!: AssignTargetsDto;

  @present
  @IsIn(DUE_DATE_MODES, modeMessage)
  due_date_mode?: DueDateMode;

  @Validate(DueDateValueRule)
  due_date_value?: unknown;

  /** Off: no in-app "course assigned" notice. Default on. */
  @present
  @RawValue()
  @IsBoolean()
  notify_in_app?: boolean;
}

/** POST /admin/enrolments/:id/cancel. The reason is optional; the service keeps 500 characters. */
export class CancelEnrolmentDto {
  @IsOptional()
  @RawValue()
  @IsString()
  @MaxLength(2000)
  reason?: string | null;
}

/** POST /admin/enrolments/:id/re-enrol, as the re-enrol window sends it. */
export class ReEnrolDto {
  @present
  @IsIn(DUE_DATE_MODES, modeMessage)
  due_date_mode?: DueDateMode;

  @Validate(DueDateValueRule)
  due_date_value?: unknown;

  @present
  @RawValue()
  @IsBoolean()
  preserve_prior_progress?: boolean;
}
