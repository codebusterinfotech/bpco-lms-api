// src/modules/learner/quiz-attempt-limits.ts
//
// OP160 (user 3a) "Give one more attempt": the one place that says how many attempts a learner has
// and when the cooldown ends, so the start check, the result, the history, the learner lesson and
// the admin enrolment screen always agree.
import { EntityManager } from 'typeorm';
import { Quiz } from '../../entities/tenant/quiz.entity';

export interface QuizGrants {
  /** Extra attempts an admin gave this enrolment for this quiz. */
  count: number;
  /** When the latest one was given. */
  lastAt: Date | null;
}

export async function loadQuizGrants(m: EntityManager, quizId: string, enrolmentId: string): Promise<QuizGrants> {
  const [row] = await m.query(
    `SELECT count(*)::int AS n, max(granted_at) AS last_at FROM quiz_attempt_grants WHERE quiz_id = $1 AND enrolment_id = $2`,
    [quizId, enrolmentId],
  );
  return { count: row?.n ?? 0, lastAt: row?.last_at ? new Date(row.last_at) : null };
}

/** Max attempts plus the extra ones given; null = no limit. */
export function attemptLimit(quiz: Pick<Quiz, 'maxAttempts'>, grants: QuizGrants): number | null {
  return quiz.maxAttempts ? quiz.maxAttempts + grants.count : null;
}

/**
 * When the learner may start again, or null when they may start now. An extra attempt given after
 * the last attempt was handed in can be started at once, so it lifts the cooldown.
 */
export function cooldownEndsAt(
  quiz: Pick<Quiz, 'cooldownHours'>,
  lastSubmittedAt: Date | null,
  grants: QuizGrants,
): Date | null {
  if (!quiz.cooldownHours || !lastSubmittedAt) return null;
  if (grants.lastAt && grants.lastAt.getTime() > lastSubmittedAt.getTime()) return null;
  const at = new Date(lastSubmittedAt.getTime() + quiz.cooldownHours * 3600_000);
  return at.getTime() > Date.now() ? at : null;
}
