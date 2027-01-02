import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { DripService } from '../enrolments/drip.service';
import { EnrolmentRollupService } from '../enrolments/enrolment-rollup.service';
import { NotificationService } from '../notifications/notification.service';
interface AnswerInput {
    question_id: string;
    selected_option_ids: string[];
}
export declare class QuizAttemptService {
    private readonly tenantDb;
    private readonly rollup;
    private readonly notifications;
    private readonly drip;
    constructor(tenantDb: TenantDataSourceService, rollup: EnrolmentRollupService, notifications: NotificationService, drip: DripService);
    start(quizId: string, userId: string): Promise<{
        attempt: {
            id: string;
            quiz_id: string;
            attempt_number: number;
            status: string;
            started_at: string;
            total_questions: number;
            total_points: number;
            pass_mark_percent: number;
            time_limit_minutes: number | null;
            time_limit_expires_at: string | null;
            randomise_question_order: boolean;
            randomise_option_order: boolean;
        };
        questions: {
            id: string;
            question_text: string;
            question_type: string;
            points: number;
            options: {
                id: string;
                option_text: string;
            }[];
        }[];
    }>;
    get(attemptId: string, userId: string): Promise<{
        attempt: {
            id: string;
            status: string;
            started_at: string;
            submitted_at: string | null;
            score_percent: number | null;
            passed: boolean | null;
            earned_points: number;
            total_points: number;
            pass_mark_percent: number;
            time_spent_seconds: number | null;
        };
        results: {
            question_id: string;
            question_text: string;
            question_type: string;
            options: {
                id: string;
                option_text: string;
            }[];
            selected_option_ids: string[];
            correct_option_ids: string[] | undefined;
            is_correct: boolean | undefined;
            points_earned: number;
            points_possible: number;
            explanation: string | null | undefined;
        }[];
    } | {
        attempt: {
            id: string;
            quiz_id: string;
            attempt_number: number;
            status: string;
            started_at: string;
            total_questions: number;
            total_points: number;
            pass_mark_percent: number;
            time_limit_minutes: number | null;
            time_limit_expires_at: string | null;
            randomise_question_order: boolean;
            randomise_option_order: boolean;
        };
        questions: {
            current_answer: {
                selected_option_ids: string[];
            };
            id: string;
            question_text: string;
            question_type: string;
            points: number;
            options: {
                id: string;
                option_text: string;
            }[];
        }[];
        flagged_question_ids: string[];
    }>;
    saveAnswers(attemptId: string, userId: string, answers: AnswerInput[]): Promise<void>;
    flag(attemptId: string, userId: string, questionId: string, flagged: boolean): Promise<{
        flagged_question_ids: string[];
    }>;
    submit(attemptId: string, userId: string): Promise<{
        quiz_completion: {
            lesson_completed: boolean;
            course_completed: boolean;
            next_lesson_id: string | null;
        };
        retry_info: {
            can_retry: boolean;
            reason: string;
            retry_at: string;
            attempts_remaining: number | null;
        } | {
            can_retry: boolean;
            reason: string;
            retry_at: null;
            attempts_remaining: number | null;
        };
        attempt: {
            id: string;
            status: string;
            started_at: string;
            submitted_at: string | null;
            score_percent: number | null;
            passed: boolean | null;
            earned_points: number;
            total_points: number;
            pass_mark_percent: number;
            time_spent_seconds: number | null;
        };
        results: {
            question_id: string;
            question_text: string;
            question_type: string;
            options: {
                id: string;
                option_text: string;
            }[];
            selected_option_ids: string[];
            correct_option_ids: string[] | undefined;
            is_correct: boolean | undefined;
            points_earned: number;
            points_possible: number;
            explanation: string | null | undefined;
        }[];
    }>;
    list(quizId: string, userId: string): Promise<{
        data: {
            id: string;
            attempt_number: number;
            status: string;
            started_at: string;
            submitted_at: string | null;
            time_spent_seconds: number | null;
            score_percent: number | null;
            passed: boolean | null;
            is_best: boolean;
        }[];
        summary: {
            best_score_percent: number | null;
            best_attempt_id: string | null;
            passed_count: number;
            total_attempts: number;
            attempts_remaining: number | null;
            can_retake: boolean;
            retake_blocked_reason: string | null;
        };
    }>;
    private notFound;
    private assertInProgress;
    private loadAttempt;
    private questionsOfAttempt;
    private attemptHeader;
    private questionsForTaking;
    private partialPoints;
    private expiresAt;
    private isExpired;
    private cooldownRetryAt;
    private timeOut;
    private grade;
    private rollupCompletion;
    private openEnrolment;
    private assertAttemptEnrolmentOpen;
    private assertQuizUnlocked;
    private quizLessonLocked;
    private enrolmentNotActive;
    private resultView;
    private submitResult;
    private gradedResults;
    private retryInfo;
}
export {};
