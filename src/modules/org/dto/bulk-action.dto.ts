// src/modules/org/dto/bulk-action.dto.ts
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsObject, IsOptional, IsUUID, Validate, ValidateIf, ValidateNested } from 'class-validator';
import type { DueDateMode } from '../../enrolments/enrolment-rollup.service';
import { DUE_DATE_MODES, DueDateValueRule } from '../../enrolments/dto/due-date.dto';

export const BULK_USER_ACTIONS = ['transfer_department', 'change_manager', 'activate', 'deactivate', 'enrol'] as const;

/** What each action needs: a department, a manager, or a course (and an optional due date). */
export class BulkUserParamsDto {
  @IsOptional() @IsUUID('all', { message: 'params.department_id must be a department id.' }) department_id?: string | null;
  @IsOptional() @IsUUID('all', { message: 'params.manager_id must be a user id.' }) manager_id?: string | null;
  @IsOptional() @IsUUID('all', { message: 'params.course_id must be a course id.' }) course_id?: string;
  @ValidateIf((_o, v) => v !== undefined) @IsIn(DUE_DATE_MODES) due_date_mode?: DueDateMode;
  @Validate(DueDateValueRule) due_date_value?: unknown;
}

/**
 * OP140 part 3: POST /users/bulk-action. Before, an id that was not an id gave a 500 and any
 * params were passed on. The service keeps its own checks (none selected, more than 500).
 */
export class BulkUserActionDto {
  @IsArray()
  @IsUUID('all', { each: true, message: 'user_ids must list user ids.' })
  user_ids!: string[];

  @IsIn(BULK_USER_ACTIONS, { message: `action must be one of: ${BULK_USER_ACTIONS.join(', ')}.` })
  action!: (typeof BULK_USER_ACTIONS)[number];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => BulkUserParamsDto)
  params?: BulkUserParamsDto;
}
