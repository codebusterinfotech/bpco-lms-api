import type { DueDateMode } from '../../enrolments/enrolment-rollup.service';
export declare const BULK_USER_ACTIONS: readonly ["transfer_department", "change_manager", "activate", "deactivate", "enrol"];
export declare class BulkUserParamsDto {
    department_id?: string | null;
    manager_id?: string | null;
    course_id?: string;
    due_date_mode?: DueDateMode;
    due_date_value?: unknown;
}
export declare class BulkUserActionDto {
    user_ids: string[];
    action: (typeof BULK_USER_ACTIONS)[number];
    params?: BulkUserParamsDto;
}
