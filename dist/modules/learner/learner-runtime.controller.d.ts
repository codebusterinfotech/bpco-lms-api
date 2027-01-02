import type { Response } from 'express';
import { AccessTokenPayload } from '../auth/auth.constants';
import { LearnerRuntimeService } from './learner-runtime.service';
import { SavePositionDto } from './dto/learner-progress.dto';
import { ListTeamDto } from './dto/team.dto';
import { TeamService } from './team.service';
export declare class LearnerRuntimeController {
    private readonly svc;
    private readonly teamSvc;
    constructor(svc: LearnerRuntimeService, teamSvc: TeamService);
    home(u: AccessTokenPayload, c?: string, d?: string, r?: string, co?: string): Promise<{
        continue_learning: {
            enrolment_id: string;
            course: {
                id: string;
                title: string;
                slug: string;
                cover_image_url: string | null;
                thumbnail_url: string | null;
                duration_estimate_minutes: number | null;
                lesson_count: number;
            } | null;
            progress_percent: number;
            lessons_completed_count: number;
            total_required_lessons: number;
            current_lesson: {} | null;
            due_date: string | null;
            last_accessed_at: string;
        }[];
        due_soon: {
            enrolment_id: string;
            course: {
                id: string;
                title: string;
                slug: string;
                cover_image_url: string | null;
                thumbnail_url: string | null;
                duration_estimate_minutes: number | null;
                lesson_count: number;
            } | null;
            progress_percent: number;
            due_date: string;
            started_at: string | null;
            days_until_due: number;
            is_overdue: boolean;
        }[];
        recently_enrolled: {
            enrolment_id: string;
            course: {
                id: string;
                title: string;
                slug: string;
                cover_image_url: string | null;
                thumbnail_url: string | null;
                duration_estimate_minutes: number | null;
                lesson_count: number;
            } | null;
            enrolled_at: string;
        }[];
        not_started: {
            enrolment_id: string;
            course: {
                id: string;
                title: string;
                slug: string;
                cover_image_url: string | null;
                thumbnail_url: string | null;
                duration_estimate_minutes: number | null;
                lesson_count: number;
            } | null;
            enrolled_at: string;
            due_date: string | null;
        }[];
        completed: {
            enrolment_id: string;
            course: {
                id: string;
                title: string;
                slug: string;
                cover_image_url: string | null;
                thumbnail_url: string | null;
                duration_estimate_minutes: number | null;
                lesson_count: number;
            } | null;
            completed_at: string | null;
            certificate_available: boolean;
        }[];
        completed_total: number;
        time_spent_seconds: number;
        weekly_lessons: {
            week_start: string;
            lessons: number;
        }[];
        quiz_results: {
            recent: {
                quiz_title: string;
                course_title: string;
                score_percent: number;
                passed: boolean;
                submitted_at: string;
                enrolment_id: string;
                lesson_id: string | null;
            }[];
            average_best_percent: number | null;
            quizzes_taken: number;
        };
        progress: {
            lessons_done: number;
            lessons_total: number;
            active_courses: number;
        };
        course_progress: {
            enrolment_id: string;
            title: string;
            progress_percent: number;
            due_date: string | null;
            is_overdue: boolean;
        }[];
    }>;
    nav(u: AccessTokenPayload): Promise<{
        show_team: boolean;
        show_certificates: boolean;
    }>;
    team(u: AccessTokenPayload, q: ListTeamDto): Promise<import("./team.service").TeamDto>;
    teamCourses(u: AccessTokenPayload): Promise<{
        items: import("./team.service").TeamCourseDto[];
        people: import("./team.service").TeamPeopleDto;
    }>;
    teamCoursesCsv(u: AccessTokenPayload): Promise<string>;
    teamPeopleCsv(u: AccessTokenPayload, q: ListTeamDto): Promise<string>;
    teamMemberCourses(userId: string, u: AccessTokenPayload): Promise<{
        items: Array<import("./team.service").TeamProgressDto & {
            id: string;
            title: string;
        }>;
    }>;
    myCourses(u: AccessTokenPayload, q: Record<string, unknown>): Promise<{
        data: {
            enrolment_id: unknown;
            course: {
                id: unknown;
                title: unknown;
                slug: unknown;
                cover_image_url: string | null;
                short_description: unknown;
                duration_estimate_minutes: unknown;
                lesson_count: unknown;
                category: {
                    id: {};
                    name: unknown;
                } | null;
            };
            status: unknown;
            progress_percent: number;
            lessons_completed_count: unknown;
            total_required_lessons: unknown;
            due_date: string | null;
            is_overdue: unknown;
            enrolled_at: string | null;
            started_at: string | null;
            completed_at: string | null;
            last_accessed_at: string | null;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    courseDetail(enrolmentId: string, u: AccessTokenPayload): Promise<{
        enrolment: {
            id: string;
            status: string;
            enrolled_at: string;
            started_at: string | null;
            completed_at: string | null;
            due_date: string | null;
            is_overdue: boolean;
            progress_percent: number;
            current_lesson_id: string | null;
            resume_lesson_id: string | null;
        };
        course: {
            id: string;
            title: string;
            slug: string;
            short_description: string;
            full_description_html: string | null;
            cover_image_url: string | null;
            thumbnail_url: string | null;
            duration_estimate_minutes: number | null;
            drip_mode: string;
            completion_rule: string;
            validity_period_days: number | null;
            closed_access: string;
            category: {
                id: string;
                name: string;
            } | null;
        };
        modules: {
            id: string;
            title: string;
            position: number;
            description: string | null;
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
                duration_estimate_minutes: number | null;
                description: string | null;
                media_duration_seconds: number | null;
                status: string;
                completion_method: string | null;
                completed_at: string | null;
                best_score_percent: number | null;
                locked: boolean;
                lock_reason: string | null;
                unlock_at: string | null;
            }[];
        }[];
    }>;
    lesson(enrolmentId: string, lessonId: string, u: AccessTokenPayload): Promise<{
        lesson: {
            id: string;
            title: string;
            content_type: import("../../entities/tenant/lesson.entity").LessonContentType;
            is_required: boolean;
            position: number;
            duration_estimate_minutes: number | null;
            description: string | null;
            module: {
                id: string;
                title: string;
                position: number;
            } | null;
        };
        locked: boolean;
        lock_reason: string | null;
        unlock_at: string | null;
        blocking_lesson: {
            id: string;
            title: string;
        } | null;
        prerequisites: {
            id: string;
            title: string;
            content_type: string;
            duration_estimate_minutes: number | null;
            position: number;
            completed: boolean;
        }[];
        prerequisites_progress: {
            completed: number;
            total: number;
        };
        content?: undefined;
        progress?: undefined;
        complete_on_open?: undefined;
        course_completed?: undefined;
        navigation?: undefined;
    } | {
        lesson: {
            id: string;
            title: string;
            content_type: import("../../entities/tenant/lesson.entity").LessonContentType;
            is_required: boolean;
            position: number;
            duration_estimate_minutes: number | null;
            description: string | null;
            module: {
                id: string;
                title: string;
                position: number;
            } | null;
        };
        content: Record<string, unknown>;
        progress: Record<string, unknown>;
        complete_on_open: boolean;
        course_completed: boolean;
        navigation: {
            previous_lesson_id: string | null;
            next_lesson_id: string | null;
        };
        locked: boolean;
        lock_reason?: undefined;
        unlock_at?: undefined;
        blocking_lesson?: undefined;
        prerequisites?: undefined;
        prerequisites_progress?: undefined;
    }>;
    complete(enrolmentId: string, lessonId: string, u: AccessTokenPayload): Promise<{
        lesson_progress: {
            lesson_id: string;
            status: string;
            completion_method: string | null;
            completed_at: string | null;
        };
        module_progress: {
            module_id: string;
            lessons_completed: number;
            total_required_lessons: number;
            status: string;
        } | null;
        enrolment: {
            id: string;
            progress_percent: number;
            lessons_completed_count: number;
            status: string;
        };
        course_completed: boolean;
        next_lesson_id: string | null;
    } | {
        completed_at: string;
        certificate_will_be_available: boolean;
        lesson_progress: {
            lesson_id: string;
            status: string;
            completion_method: string | null;
            completed_at: string | null;
        };
        module_progress: {
            module_id: string;
            lessons_completed: number;
            total_required_lessons: number;
            status: string;
        } | null;
        enrolment: {
            id: string;
            progress_percent: number;
            lessons_completed_count: number;
            status: string;
        };
        course_completed: boolean;
        next_lesson_id: string | null;
    }>;
    position(enrolmentId: string, lessonId: string, body: SavePositionDto, u: AccessTokenPayload): Promise<Record<string, unknown>>;
    linkClick(token: string, res: Response): Promise<void>;
    completionSummary(enrolmentId: string, u: AccessTokenPayload): Promise<{
        enrolment: {
            id: string;
            course_id: string;
            course_title: string;
            enrolled_at: string;
            completed_at: string | null;
            duration_days: number;
        };
        stats: {
            lessons_completed: any;
            total_lessons: number;
            final_quiz: null;
        };
        certificate: {
            state: import("../certificates/certificate-requests.service").LearnerCertState;
            available: boolean;
            generated_at: null;
            download_url: null;
            expires_at: null;
        };
    }>;
    certificate(_enrolmentId: string): void;
}
