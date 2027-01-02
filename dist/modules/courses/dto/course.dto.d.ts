export declare const DRIP_MODES: readonly ["free", "sequential_lesson", "sequential_module", "scheduled", "scheduled_and_sequential"];
export declare const SCHEDULE_GRANULARITIES: readonly ["module", "lesson"];
export declare const SCHEDULE_DATE_MODES: readonly ["relative_enrolment", "absolute"];
export declare const RE_ENROLMENT_POLICIES: readonly ["auto_renew", "notify_only", "none"];
export declare const CLOSED_ACCESS_MODES: readonly ["completed_only", "all", "none"];
export declare const AUDIENCE_GENDERS: readonly ["male", "female"];
export declare class CreateCourseDto {
    title: string;
    short_description: string;
    category_id: string;
    slug?: string;
}
export declare class UpdateCourseDto {
    title?: string;
    short_description?: string;
    full_description?: string;
    cover_image_url?: string | null;
    thumbnail_url?: string | null;
    category_id?: string;
    slug?: string;
    estimated_duration_minutes?: number | null;
    default_due_date_offset_days?: number | null;
    validity_period_days?: number | null;
    re_enrolment_policy?: (typeof RE_ENROLMENT_POLICIES)[number];
    closed_access?: (typeof CLOSED_ACCESS_MODES)[number];
    drip_mode?: (typeof DRIP_MODES)[number];
    schedule_granularity?: (typeof SCHEDULE_GRANULARITIES)[number] | null;
    schedule_date_mode?: (typeof SCHEDULE_DATE_MODES)[number] | null;
    signatory_name_override?: string | null;
    signatory_title_override?: string | null;
    signatory_image_url_override?: string | null;
    issues_certificate?: boolean;
    issue_to_completed?: boolean;
    certificate_template_override_title?: string | null;
    certificate_template_override_subtitle?: string | null;
    certificate_signatory_override_id?: string | null;
    audience_designation_ids?: number[];
    audience_genders?: (typeof AUDIENCE_GENDERS)[number][];
}
export declare class ArchiveCourseDto {
    reason?: string;
}
export declare class ReassignOwnerDto {
    owner_id: string;
}
export declare class AddCollaboratorDto {
    user_id: string;
}
export declare const DESTRUCTIVE_ACTIONS: readonly ["delete_module", "delete_lesson", "edit_quiz_question", "edit_quiz_pass_mark", "replace_video"];
export declare class DestructiveImpactDto {
    action: (typeof DESTRUCTIVE_ACTIONS)[number];
    target_id: string;
}
export declare class CourseListQueryDto {
    status?: string;
    category_id?: string;
    owner_id?: string;
    sort?: string;
    cursor?: string;
    limit?: string;
}
export declare class ReorderCoursesDto {
    order: string[];
}
