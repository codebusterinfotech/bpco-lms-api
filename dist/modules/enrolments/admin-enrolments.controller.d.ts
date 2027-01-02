import { AccessTokenPayload } from '../auth/auth.constants';
import { AdminEnrolmentsService } from './admin-enrolments.service';
import { BulkDueDateDto, UpdateDueDateDto } from './dto/due-date.dto';
import { AssignEnrolmentDto, CancelEnrolmentDto, ReEnrolDto } from './dto/enrolment-actions.dto';
export declare class AdminEnrolmentsController {
    private readonly svc;
    constructor(svc: AdminEnrolmentsService);
    assign(body: AssignEnrolmentDto, u: AccessTokenPayload, key?: string): Promise<unknown>;
    dryRun(body: AssignEnrolmentDto): Promise<Record<string, unknown>>;
    list(courseId: string, q: Record<string, unknown>, u: AccessTokenPayload): Promise<{
        data: any;
        aggregates: {
            total: number;
            by_status: {
                active: number;
                completed: number;
                expired: number;
                cancelled: number;
            };
            overdue_count: number;
            not_started_count: number;
        };
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    intents(courseId: string, q: Record<string, unknown>, u: AccessTokenPayload): Promise<{
        data: {
            id: unknown;
            user: {
                id: unknown;
                name: unknown;
            };
            source_type: unknown;
            source: {
                id: unknown;
                name: {};
            } | null;
            requested_by: {
                id: {};
                name: unknown;
            } | null;
            requested_due_date: string | null;
            resolution: unknown;
            resulting_enrolment_id: unknown;
            created_at: string;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    bulkDueDate(body: BulkDueDateDto): Promise<{
        updated: number;
        skipped: number;
        errors: {
            enrolment_id: string;
            error: string;
        }[];
    }>;
    detail(enrolmentId: string, u: AccessTokenPayload): Promise<{
        enrolment: {
            id: unknown;
            user: {
                id: unknown;
                name: unknown;
                email: string;
                designation: {} | null;
                department: {
                    id: {};
                    name: unknown;
                } | null;
                is_active: boolean;
            };
            source_type: string;
            source: {
                id: unknown;
                name: {};
            } | null;
            enrolled_by: {
                id: {};
                name: unknown;
            } | null;
            enrolled_at: string | null;
            started_at: string | null;
            completed_at: string | null;
            expires_at: string | null;
            due_date: string | null;
            is_overdue: unknown;
            status: unknown;
            progress_percent: number;
            lessons_completed_count: unknown;
            total_required_lessons: unknown;
            last_accessed_at: string | null;
            last_reminded_at: string | null;
        };
        active_enrolment_id: string | null;
        course: {
            id: string;
            title: string;
            slug: string;
            drip_mode: string;
            status: import("../../entities/tenant/course.entity").CourseStatus;
            validity_period_days: number | null;
            re_enrolment_policy: string;
            default_due_date_offset_days: number | null;
        };
        modules: {
            id: string;
            title: string;
            position: number;
            status: string;
            lessons_completed: number;
            total_required_lessons: number;
            completed_at: string | null;
            lessons: {
                id: string;
                title: string;
                content_type: import("../../entities/tenant/lesson.entity").LessonContentType;
                is_required: boolean;
                position: number;
                status: string;
                completion_method: string | null;
                completed_at: string | null;
                time_spent_seconds: number;
                best_score_percent: number | null;
            }[];
        }[];
        quiz_attempts: {
            id: unknown;
            quiz_id: unknown;
            lesson_id: unknown;
            lesson_title: unknown;
            attempt_number: unknown;
            status: unknown;
            started_at: string | null;
            submitted_at: string | null;
            score_percent: number | null;
            passed: unknown;
        }[];
        quizzes: {
            quiz_id: string;
            lesson_title: string | null;
            attempts_used: number;
            max_attempts: number | null;
            extra_attempts: number;
            passed: boolean;
            can_give_attempt: boolean;
        }[];
    }>;
    dueDate(enrolmentId: string, body: UpdateDueDateDto): Promise<{
        id: string;
        due_date: string | null;
        is_overdue: boolean;
    }>;
    cancel(enrolmentId: string, body: CancelEnrolmentDto, u: AccessTokenPayload): Promise<{
        id: string;
        status: string;
        cancelled_at: string;
        cancelled_by: {
            id: string;
            name: any;
        };
    }>;
    remind(enrolmentId: string, u: AccessTokenPayload): Promise<{
        id: string;
        last_reminded_at: string;
    }>;
    extraAttempt(enrolmentId: string, quizId: string, u: AccessTokenPayload): Promise<{
        quiz_id: string;
        extra_attempts: number;
        max_attempts: number | null;
    }>;
    reEnrol(enrolmentId: string, body: ReEnrolDto, u: AccessTokenPayload): Promise<{
        new_enrolment: {
            id: unknown;
            user: {
                id: unknown;
                name: unknown;
                email: string;
                designation: {} | null;
                department: {
                    id: {};
                    name: unknown;
                } | null;
                is_active: boolean;
            };
            source_type: string;
            source: {
                id: unknown;
                name: {};
            } | null;
            enrolled_by: {
                id: {};
                name: unknown;
            } | null;
            enrolled_at: string | null;
            started_at: string | null;
            completed_at: string | null;
            expires_at: string | null;
            due_date: string | null;
            is_overdue: unknown;
            status: unknown;
            progress_percent: number;
            lessons_completed_count: unknown;
            total_required_lessons: unknown;
            last_accessed_at: string | null;
            last_reminded_at: string | null;
        } | {
            id: string;
        };
        previous_enrolment_id: string;
    }>;
}
