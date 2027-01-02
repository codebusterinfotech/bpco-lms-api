import { ValidationArguments, ValidatorConstraintInterface } from 'class-validator';
import type { DueDateMode } from '../enrolment-rollup.service';
export declare const DUE_DATE_MODES: readonly DueDateMode[];
export declare class DueDateValueRule implements ValidatorConstraintInterface {
    validate(value: unknown, args: ValidationArguments): boolean;
    defaultMessage(): string;
}
export declare class UpdateDueDateDto {
    due_date_mode: DueDateMode;
    due_date_value?: unknown;
}
export declare class BulkDueDateDto extends UpdateDueDateDto {
    enrolment_ids: string[];
}
