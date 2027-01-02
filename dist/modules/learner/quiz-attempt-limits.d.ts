import { EntityManager } from 'typeorm';
import { Quiz } from '../../entities/tenant/quiz.entity';
export interface QuizGrants {
    count: number;
    lastAt: Date | null;
}
export declare function loadQuizGrants(m: EntityManager, quizId: string, enrolmentId: string): Promise<QuizGrants>;
export declare function attemptLimit(quiz: Pick<Quiz, 'maxAttempts'>, grants: QuizGrants): number | null;
export declare function cooldownEndsAt(quiz: Pick<Quiz, 'cooldownHours'>, lastSubmittedAt: Date | null, grants: QuizGrants): Date | null;
