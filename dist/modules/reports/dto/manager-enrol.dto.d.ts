import type { DueDateMode } from '../../enrolments/enrolment-rollup.service';
export declare class ManagerEnrolDto {
    course_id: string;
    user_ids: string[];
    due_date_mode?: DueDateMode;
    due_date_value?: unknown;
    notify_in_app?: boolean;
}
