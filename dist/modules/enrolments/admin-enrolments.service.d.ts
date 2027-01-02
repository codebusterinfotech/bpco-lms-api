import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Course } from '../../entities/tenant/course.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { NotificationService } from '../notifications/notification.service';
import { EnrolmentRollupService, DueDateMode } from './enrolment-rollup.service';
import { AccessTokenPayload } from '../auth/auth.constants';
import { AuditService } from '../../common/services/audit.service';
interface AssignBody {
    course_id: string;
    targets?: {
        user_ids?: string[];
        department_ids?: string[];
        cohort_ids?: string[];
    };
    due_date_mode?: DueDateMode;
    due_date_value?: unknown;
    source_type_override?: 'manager';
    notify_in_app?: boolean;
    leave_enrolled_as_is?: boolean;
}
export declare class AdminEnrolmentsService {
    private readonly tenantDb;
    private readonly notifications;
    private readonly rollup;
    private readonly audit;
    constructor(tenantDb: TenantDataSourceService, notifications: NotificationService, rollup: EnrolmentRollupService, audit: AuditService);
    private enrolmentLabel;
    assign(body: AssignBody, actor: AccessTokenPayload, idempotencyKey?: string): Promise<unknown>;
    dryRun(body: AssignBody): Promise<Record<string, unknown>>;
    listForCourse(courseId: string, q: Record<string, unknown>, actor: AccessTokenPayload): Promise<{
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
    detail(enrolmentId: string, actor: AccessTokenPayload): Promise<{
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
    updateDueDate(enrolmentId: string, body: {
        due_date_mode?: DueDateMode;
        due_date_value?: unknown;
    }): Promise<{
        id: string;
        due_date: string | null;
        is_overdue: boolean;
    }>;
    bulkDueDate(body: {
        enrolment_ids?: string[];
        due_date_mode?: DueDateMode;
        due_date_value?: unknown;
    }): Promise<{
        updated: number;
        skipped: number;
        errors: {
            enrolment_id: string;
            error: string;
        }[];
    }>;
    cancel(enrolmentId: string, body: {
        reason?: string;
    }, actor: AccessTokenPayload): Promise<{
        id: string;
        status: string;
        cancelled_at: string;
        cancelled_by: {
            id: string;
            name: any;
        };
    }>;
    reEnrol(enrolmentId: string, body: {
        due_date_mode?: DueDateMode;
        due_date_value?: unknown;
        preserve_prior_progress?: boolean;
    }, actor: AccessTokenPayload): Promise<{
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
    createAutoRenewal(m: EntityManager, prior: Enrolment, course: Course): Promise<Enrolment>;
    listIntents(courseId: string, q: Record<string, unknown>, actor: AccessTokenPayload): Promise<{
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
    private createEnrolment;
    private intentRow;
    private applySourceOverride;
    private checkAssignBody;
    private resolveTargets;
    private loadUsers;
    private loadAssignableCourse;
    private dueDateDiffers;
    private listItem;
    remind(enrolmentId: string, actor: AccessTokenPayload): Promise<{
        id: string;
        last_reminded_at: string;
    }>;
    private quizAttemptStates;
    private canGiveAttempt;
    giveExtraAttempt(enrolmentId: string, quizId: string, actor: AccessTokenPayload): Promise<{
        quiz_id: string;
        extra_attempts: number;
        max_attempts: number | null;
    }>;
    private arr;
    private assertCourseVisible;
    private assertCourseVisibleAdmin;
    private notFound;
    private enrolmentNotActive;
}
export {};
