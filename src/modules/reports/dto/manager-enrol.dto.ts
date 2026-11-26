// src/modules/reports/dto/manager-enrol.dto.ts
import { IsArray, IsBoolean, IsIn, IsUUID, Validate, ValidateIf } from 'class-validator';
import { RawValue } from '../../../common/decorators/raw-value.decorator';
import type { DueDateMode } from '../../enrolments/enrolment-rollup.service';
import { DUE_DATE_MODES, DueDateValueRule } from '../../enrolments/dto/due-date.dto';

/** A field that may be left out, but not sent as null. */
const present = ValidateIf((_o, v) => v !== undefined);

/**
 * OP140 part 3: POST /admin/enrol/team and /admin/enrol/team/dry-run, as the manager enrol
 * wizard sends them. The service still checks that every person is the manager's direct report.
 */
export class ManagerEnrolDto {
  @IsUUID('all', { message: 'course_id must be a valid course id.' })
  course_id!: string;

  @IsArray()
  @IsUUID('all', { each: true, message: 'user_ids must list user ids.' })
  user_ids!: string[];

  @present
  @IsIn(DUE_DATE_MODES, { message: `due_date_mode must be one of: ${DUE_DATE_MODES.join(', ')}.` })
  due_date_mode?: DueDateMode;

  @Validate(DueDateValueRule)
  due_date_value?: unknown;

  @present
  @RawValue()
  @IsBoolean()
  notify_in_app?: boolean;
}
