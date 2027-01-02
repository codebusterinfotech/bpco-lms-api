export declare const CONTENT_TYPES: readonly ["video", "pdf", "audio", "text", "quiz", "image_gallery", "youtube", "external_link"];
export declare class CreateLessonDto {
    title: string;
    description?: string | null;
    content_type: (typeof CONTENT_TYPES)[number];
    sort_order?: number;
    is_required?: boolean;
    estimated_duration_minutes?: number | null;
    unlock_offset_days?: number | null;
    unlock_date?: string | null;
}
export declare class UpdateLessonDto {
    title?: string;
    description?: string | null;
    is_required?: boolean;
    estimated_duration_minutes?: number | null;
    complete_on_open?: boolean;
    unlock_offset_days?: number | null;
    unlock_date?: string | null;
}
export declare class ReorderLessonsDto {
    lesson_ids: string[];
}
export declare class MoveLessonDto {
    target_module_id: string;
    sort_order?: number;
}
