"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadQuizGrants = loadQuizGrants;
exports.attemptLimit = attemptLimit;
exports.cooldownEndsAt = cooldownEndsAt;
async function loadQuizGrants(m, quizId, enrolmentId) {
    const [row] = await m.query(`SELECT count(*)::int AS n, max(granted_at) AS last_at FROM quiz_attempt_grants WHERE quiz_id = $1 AND enrolment_id = $2`, [quizId, enrolmentId]);
    return { count: row?.n ?? 0, lastAt: row?.last_at ? new Date(row.last_at) : null };
}
function attemptLimit(quiz, grants) {
    return quiz.maxAttempts ? quiz.maxAttempts + grants.count : null;
}
function cooldownEndsAt(quiz, lastSubmittedAt, grants) {
    if (!quiz.cooldownHours || !lastSubmittedAt)
        return null;
    if (grants.lastAt && grants.lastAt.getTime() > lastSubmittedAt.getTime())
        return null;
    const at = new Date(lastSubmittedAt.getTime() + quiz.cooldownHours * 3600_000);
    return at.getTime() > Date.now() ? at : null;
}
//# sourceMappingURL=quiz-attempt-limits.js.map