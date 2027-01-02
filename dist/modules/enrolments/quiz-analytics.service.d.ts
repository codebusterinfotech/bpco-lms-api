import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
export declare class QuizAnalyticsService {
    private readonly tenantDb;
    constructor(tenantDb: TenantDataSourceService);
    courseAnalytics(courseId: string, actor: AccessTokenPayload): Promise<{
        data: {
            quiz_id: unknown;
            lesson_id: unknown;
            lesson_title: unknown;
            question_count: unknown;
            total_points: unknown;
            attempt_count: any;
            avg_score_percent: number | null;
            pass_rate_percent: number | null;
            most_missed_question: {
                id: any;
                question_text: any;
                incorrect_rate_percent: number;
            } | null;
            cached_stats_last_recomputed_at: string | null;
        }[];
    }>;
    quizAttempts(quizId: string, q: Record<string, unknown>, actor: AccessTokenPayload): Promise<{
        data: {
            id: unknown;
            user: {
                id: unknown;
                name: unknown;
                email: string;
            };
            attempt_number: unknown;
            status: unknown;
            started_at: string | null;
            submitted_at: string | null;
            time_spent_seconds: unknown;
            score_percent: number | null;
            passed: unknown;
            earned_points: number;
            total_points: unknown;
        }[];
        pagination: {
            page: number;
            page_size: number;
            total: number;
            total_pages: number;
        };
    }>;
    attemptDetail(attemptId: string, actor: AccessTokenPayload): Promise<{
        attempt: {
            id: any;
            quiz: {
                id: any;
                title: any;
            };
            user: {
                id: any;
                name: any;
            };
            attempt_number: any;
            status: any;
            started_at: string | null;
            submitted_at: string | null;
            time_spent_seconds: any;
            score_percent: number | null;
            passed: any;
            pass_mark_percent: any;
            earned_points: number;
            total_points: any;
        };
        answers: {
            question_id: unknown;
            question_text: unknown;
            question_type: unknown;
            selected_option_ids: string[];
            correct_option_ids: string[];
            options: {
                id: string;
                option_text: string;
                is_correct: boolean;
                selected: boolean;
            }[];
            is_correct: {};
            points_earned: number;
            points_possible: unknown;
            explanation: unknown;
        }[];
    }>;
    private mostMissedQuestion;
    private quizCourse;
    progressAnalytics(courseId: string, range: string, actor: AccessTokenPayload): Promise<{
        range: string;
        granularity: "month" | "day" | "week";
        trend: any;
        mix: any;
        generated_at: string;
    }>;
    private assertCourseVisible;
    private notFound;
}
