import type { DueDateMode } from '../enrolment-rollup.service';
export declare class AssignTargetsDto {
    user_ids?: string[];
    department_ids?: string[];
    cohort_ids?: string[];
}
export declare class AssignEnrolmentDto {
    course_id: string;
    targets: AssignTargetsDto;
    due_date_mode?: DueDateMode;
    due_date_value?: unknown;
    notify_in_app?: boolean;
}
export declare class CancelEnrolmentDto {
    reason?: string | null;
}
export declare class ReEnrolDto {
    due_date_mode?: DueDateMode;
    due_date_value?: unknown;
    preserve_prior_progress?: boolean;
}
