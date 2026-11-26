// src/modules/enrolments/dto/due-date.dto.ts
import {
  IsArray,
  IsIn,
  IsUUID,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import type { DueDateMode } from '../enrolment-rollup.service';

export const DUE_DATE_MODES: readonly DueDateMode[] = ['relative', 'absolute', 'course_default', 'none'];

/**
 * OP140: the value must fit the mode: a number of days for "relative", a date for "absolute",
 * nothing for "course_default" and "none". Before, a bad value or an unknown mode quietly
 * cleared the due date.
 */
@ValidatorConstraint({ name: 'dueDateValue' })
export class DueDateValueRule implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const mode = (args.object as { due_date_mode?: unknown }).due_date_mode;
    if (mode === 'relative') return typeof value === 'number' && Number.isFinite(value);
    if (mode === 'absolute') return typeof value === 'string' && !Number.isNaN(Date.parse(value));
    return value === undefined || value === null;
  }

  defaultMessage(): string {
    return 'due_date_value must be a number of days for "relative", a date for "absolute", and left out otherwise.';
  }
}

/** PATCH /admin/enrolments/:id/due-date, as the due date window sends it. */
export class UpdateDueDateDto {
  @IsIn(DUE_DATE_MODES, { message: `due_date_mode must be one of: ${DUE_DATE_MODES.join(', ')}.` })
  due_date_mode!: DueDateMode;

  @Validate(DueDateValueRule)
  due_date_value?: unknown;
}

/** PATCH /admin/enrolments/bulk-due-date. More than 500 ids keeps the service's own "too_many_ids" answer. */
export class BulkDueDateDto extends UpdateDueDateDto {
  @IsArray()
  @IsUUID('all', { each: true, message: 'enrolment_ids must list enrolment ids.' })
  enrolment_ids!: string[];
}
