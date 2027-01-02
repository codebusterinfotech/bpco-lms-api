"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizAttemptService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const quiz_entity_1 = require("../../entities/tenant/quiz.entity");
const quiz_question_entity_1 = require("../../entities/tenant/quiz-question.entity");
const quiz_question_option_entity_1 = require("../../entities/tenant/quiz-question-option.entity");
const quiz_attempt_entity_1 = require("../../entities/tenant/quiz-attempt.entity");
const quiz_attempt_answer_entity_1 = require("../../entities/tenant/quiz-attempt-answer.entity");
const quiz_attempt_flag_entity_1 = require("../../entities/tenant/quiz-attempt-flag.entity");
const course_entity_1 = require("../../entities/tenant/course.entity");
const enrolment_entity_1 = require("../../entities/tenant/enrolment.entity");
const lesson_entity_1 = require("../../entities/tenant/lesson.entity");
const lesson_progress_entity_1 = require("../../entities/tenant/lesson-progress.entity");
const drip_service_1 = require("../enrolments/drip.service");
const enrolment_rollup_service_1 = require("../enrolments/enrolment-rollup.service");
const notification_service_1 = require("../notifications/notification.service");
const seeded_shuffle_1 = require("./seeded-shuffle");
const quiz_attempt_limits_1 = require("./quiz-attempt-limits");
const enrolment_state_1 = require("./enrolment-state");
const lesson_progress_row_1 = require("./lesson-progress-row");
const GRACE_SECONDS = 30;
const OPEN_ENROLMENT = ['active', 'completed'];
let QuizAttemptService = class QuizAttemptService {
    tenantDb;
    rollup;
    notifications;
    drip;
    constructor(tenantDb, rollup, notifications, drip) {
        this.tenantDb = tenantDb;
        this.rollup = rollup;
        this.notifications = notifications;
        this.drip = drip;
    }
    async start(quizId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await m.getRepository(quiz_entity_1.Quiz).findOne({ where: { id: quizId } });
            if (!quiz)
                throw this.notFound();
            const questions = await m
                .getRepository(quiz_question_entity_1.QuizQuestion)
                .find({ where: { quizId }, order: { sortOrder: 'ASC' } });
            if (questions.length === 0)
                throw new common_1.UnprocessableEntityException({
                    error: { code: 'quiz_has_no_questions', message: 'This quiz has no questions.' },
                });
            const enrolment = await this.openEnrolment(m, userId, quiz.courseId);
            if ((0, enrolment_state_1.isPastValidity)(enrolment))
                throw this.enrolmentNotActive();
            await m.query(`SELECT id FROM enrolments WHERE id = $1 FOR UPDATE`, [enrolment.id]);
            await this.assertQuizUnlocked(m, quiz, enrolment);
            const attemptRepo = m.getRepository(quiz_attempt_entity_1.QuizAttempt);
            if (!quiz.allowRetakeAfterPass) {
                const passed = await attemptRepo.count({ where: { quizId, enrolmentId: enrolment.id, passed: true } });
                if (passed)
                    throw new common_1.ConflictException({
                        error: { code: 'already_passed', message: 'You have already passed this quiz.' },
                    });
            }
            const open = await attemptRepo.findOne({ where: { quizId, enrolmentId: enrolment.id, status: 'in_progress' } });
            if (open) {
                if (!this.isExpired(open, quiz)) {
                    throw new common_1.ConflictException({
                        error: {
                            code: 'already_in_progress',
                            message: 'An attempt is already in progress.',
                            details: { attempt_id: open.id },
                        },
                    });
                }
                await this.timeOut(m, open, quiz);
            }
            const used = await attemptRepo.count({
                where: { quizId, enrolmentId: enrolment.id, status: (0, typeorm_1.In)(['submitted', 'timed_out']) },
            });
            const grants = await (0, quiz_attempt_limits_1.loadQuizGrants)(m, quizId, enrolment.id);
            const limit = (0, quiz_attempt_limits_1.attemptLimit)(quiz, grants);
            if (limit && used >= limit)
                throw new common_1.ConflictException({
                    error: { code: 'max_attempts_exceeded', message: 'No attempts remaining.' },
                });
            const cooldownRetryAt = await this.cooldownRetryAt(m, quiz, enrolment.id, grants);
            if (cooldownRetryAt)
                throw new common_1.ConflictException({
                    error: {
                        code: 'cooldown_active',
                        message: 'Please wait before retrying.',
                        details: { retry_at: cooldownRetryAt.toISOString() },
                    },
                });
            const totalPoints = questions.reduce((s, q) => s + q.points, 0);
            const attempt = await attemptRepo.save(attemptRepo.create({
                quizId,
                userId,
                enrolmentId: enrolment.id,
                attemptNumber: used + 1,
                totalQuestions: questions.length,
                totalPoints,
                passMarkPercent: quiz.passMarkPercent,
                status: 'in_progress',
            }));
            return {
                attempt: this.attemptHeader(attempt, quiz),
                questions: await this.questionsForTaking(m, questions, quiz, attempt.id),
            };
        });
    }
    async get(attemptId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const { attempt, quiz } = await this.loadAttempt(m, attemptId, userId);
            if (attempt.status === 'in_progress' && this.isExpired(attempt, quiz)) {
                await this.timeOut(m, attempt, quiz);
            }
            if (attempt.status === 'in_progress') {
                const questions = await this.questionsOfAttempt(m, attempt);
                const answers = await m.getRepository(quiz_attempt_answer_entity_1.QuizAttemptAnswer).find({ where: { attemptId } });
                const byQ = new Map(answers.map((a) => [a.questionId, a.selectedOptionIds]));
                const flags = await m.getRepository(quiz_attempt_flag_entity_1.QuizAttemptFlag).find({ where: { attemptId } });
                return {
                    attempt: this.attemptHeader(attempt, quiz),
                    questions: (await this.questionsForTaking(m, questions, quiz, attempt.id)).map((q) => ({
                        ...q,
                        current_answer: { selected_option_ids: byQ.get(q.id) ?? [] },
                    })),
                    flagged_question_ids: flags.map((f) => f.questionId),
                };
            }
            return this.resultView(m, attempt, quiz);
        });
    }
    async saveAnswers(attemptId, userId, answers) {
        return this.tenantDb.runInTenant(async (m) => {
            const { attempt, quiz } = await this.loadAttempt(m, attemptId, userId, true);
            this.assertInProgress(attempt);
            const enrolment = await this.assertAttemptEnrolmentOpen(m, attempt);
            await this.assertQuizUnlocked(m, quiz, enrolment);
            if (this.isExpired(attempt, quiz)) {
                await this.timeOut(m, attempt, quiz);
                throw new common_1.ConflictException({
                    error: { code: 'time_limit_exceeded', message: 'The time limit was exceeded.' },
                });
            }
            const questions = await m.getRepository(quiz_question_entity_1.QuizQuestion).find({ where: { quizId: attempt.quizId } });
            const qIds = new Set(questions.map((q) => q.id));
            const optRepo = m.getRepository(quiz_question_option_entity_1.QuizQuestionOption);
            const ansRepo = m.getRepository(quiz_attempt_answer_entity_1.QuizAttemptAnswer);
            for (const a of answers ?? []) {
                if (!qIds.has(a.question_id))
                    throw new common_1.BadRequestException({
                        error: { code: 'validation_error', message: 'Question does not belong to this quiz.' },
                    });
                const selected = Array.isArray(a.selected_option_ids) ? a.selected_option_ids : [];
                if (selected.length) {
                    const valid = await optRepo.count({ where: { questionId: a.question_id, id: (0, typeorm_1.In)(selected) } });
                    if (valid !== selected.length)
                        throw new common_1.BadRequestException({
                            error: { code: 'validation_error', message: 'Option does not belong to the question.' },
                        });
                }
                const existing = await ansRepo.findOne({
                    where: { attemptId, questionId: a.question_id },
                });
                if (existing)
                    await ansRepo.update({ id: existing.id }, { selectedOptionIds: selected });
                else
                    await ansRepo.save(ansRepo.create({ attemptId, questionId: a.question_id, selectedOptionIds: selected }));
            }
        });
    }
    async flag(attemptId, userId, questionId, flagged) {
        return this.tenantDb.runInTenant(async (m) => {
            const { attempt } = await this.loadAttempt(m, attemptId, userId, true);
            this.assertInProgress(attempt);
            const belongs = await m
                .getRepository(quiz_question_entity_1.QuizQuestion)
                .count({ where: { id: questionId, quizId: attempt.quizId } });
            if (!belongs)
                throw new common_1.BadRequestException({
                    error: { code: 'validation_error', message: 'Question does not belong to this quiz.' },
                });
            const repo = m.getRepository(quiz_attempt_flag_entity_1.QuizAttemptFlag);
            const existing = await repo.findOne({ where: { attemptId, questionId } });
            if (flagged && !existing)
                await repo.save(repo.create({ attemptId, questionId }));
            if (!flagged && existing)
                await repo.delete({ id: existing.id });
            const flags = await repo.find({ where: { attemptId } });
            return { flagged_question_ids: flags.map((f) => f.questionId) };
        });
    }
    async submit(attemptId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const { attempt, quiz } = await this.loadAttempt(m, attemptId, userId);
            if (attempt.status !== 'in_progress') {
                return this.submitResult(m, attempt, quiz);
            }
            const enrolment = await this.assertAttemptEnrolmentOpen(m, attempt);
            await this.assertQuizUnlocked(m, quiz, enrolment);
            await this.grade(m, attempt, quiz, 'submitted');
            return this.submitResult(m, attempt, quiz);
        });
    }
    async list(quizId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await m.getRepository(quiz_entity_1.Quiz).findOne({ where: { id: quizId } });
            if (!quiz)
                throw this.notFound();
            const current = await m.getRepository(enrolment_entity_1.Enrolment).findOne({
                where: { userId, courseId: quiz.courseId, status: (0, typeorm_1.In)(OPEN_ENROLMENT) },
                order: { status: 'ASC' },
            }) ?? await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { userId, courseId: quiz.courseId }, order: { enrolledAt: 'DESC' } });
            const attempts = current
                ? await m.getRepository(quiz_attempt_entity_1.QuizAttempt).find({ where: { quizId, userId, enrolmentId: current.id }, order: { attemptNumber: 'ASC' } })
                : [];
            const finished = attempts.filter((a) => a.status === 'submitted' || a.status === 'timed_out');
            const best = finished.reduce((b, a) => (Number(a.scorePercent ?? 0) > Number(b?.scorePercent ?? -1) ? a : b), null);
            const passedCount = finished.filter((a) => a.passed).length;
            const grants = current ? await (0, quiz_attempt_limits_1.loadQuizGrants)(m, quizId, current.id) : { count: 0, lastAt: null };
            const limit = (0, quiz_attempt_limits_1.attemptLimit)(quiz, grants);
            const retry = this.retryInfo(quiz, finished, grants);
            return {
                data: attempts.map((a) => ({
                    id: a.id,
                    attempt_number: a.attemptNumber,
                    status: a.status,
                    started_at: a.startedAt.toISOString(),
                    submitted_at: a.submittedAt ? a.submittedAt.toISOString() : null,
                    time_spent_seconds: a.timeSpentSeconds,
                    score_percent: a.scorePercent != null ? Number(a.scorePercent) : null,
                    passed: a.passed,
                    is_best: best?.id === a.id,
                })),
                summary: {
                    best_score_percent: best ? Number(best.scorePercent) : null,
                    best_attempt_id: best?.id ?? null,
                    passed_count: passedCount,
                    total_attempts: finished.length,
                    attempts_remaining: limit ? Math.max(0, limit - finished.length) : null,
                    can_retake: retry.can_retry,
                    retake_blocked_reason: retry.can_retry ? null : retry.reason,
                },
            };
        });
    }
    notFound() {
        return new common_1.NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
    }
    assertInProgress(a) {
        if (a.status !== 'in_progress')
            throw new common_1.ConflictException({
                error: { code: 'attempt_not_in_progress', message: 'This attempt is no longer in progress.' },
            });
    }
    async loadAttempt(m, attemptId, userId, ownerOnly = false) {
        const attempt = await m.getRepository(quiz_attempt_entity_1.QuizAttempt).findOne({ where: { id: attemptId } });
        if (!attempt)
            throw this.notFound();
        if (ownerOnly && attempt.userId !== userId)
            throw new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'Not your attempt.' } });
        if (attempt.userId !== userId)
            throw new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'Not your attempt.' } });
        const quiz = await m.getRepository(quiz_entity_1.Quiz).findOne({ where: { id: attempt.quizId } });
        if (!quiz)
            throw this.notFound();
        return { attempt, quiz };
    }
    questionsOfAttempt(m, attempt) {
        return m.getRepository(quiz_question_entity_1.QuizQuestion).find({
            where: { quizId: attempt.quizId, createdAt: (0, typeorm_1.LessThanOrEqual)(attempt.startedAt) },
            order: { sortOrder: 'ASC' },
        });
    }
    attemptHeader(a, quiz) {
        return {
            id: a.id,
            quiz_id: a.quizId,
            attempt_number: a.attemptNumber,
            status: a.status,
            started_at: a.startedAt.toISOString(),
            total_questions: a.totalQuestions,
            total_points: a.totalPoints,
            pass_mark_percent: a.passMarkPercent,
            time_limit_minutes: quiz.timeLimitMinutes,
            time_limit_expires_at: this.expiresAt(a, quiz)?.toISOString() ?? null,
            randomise_question_order: quiz.randomiseQuestionOrder,
            randomise_option_order: quiz.randomiseOptionOrder,
        };
    }
    async questionsForTaking(m, questions, quiz, attemptId) {
        const optRepo = m.getRepository(quiz_question_option_entity_1.QuizQuestionOption);
        const out = [];
        const ordered = quiz.randomiseQuestionOrder ? (0, seeded_shuffle_1.seededShuffle)(questions, attemptId) : questions;
        for (const q of ordered) {
            const sorted = await optRepo.find({ where: { questionId: q.id }, order: { sortOrder: 'ASC' } });
            const opts = quiz.randomiseOptionOrder ? (0, seeded_shuffle_1.seededShuffle)(sorted, `${attemptId}:${q.id}`) : sorted;
            out.push({
                id: q.id,
                question_text: q.questionText,
                question_type: q.questionType,
                points: q.points,
                options: opts.map((o) => ({ id: o.id, option_text: o.optionText })),
            });
        }
        return out;
    }
    partialPoints(q, correctIds, given) {
        if (!q.partialCreditEnabled || q.questionType !== 'multiple_choice' || !correctIds.length)
            return 0;
        const right = correctIds.filter((id) => given.has(id)).length;
        const wrong = given.size - right;
        const share = q.points / correctIds.length;
        return Math.max(0, Math.round((right - wrong) * share * 100) / 100);
    }
    expiresAt(a, quiz) {
        if (!quiz.timeLimitMinutes)
            return null;
        return new Date(a.startedAt.getTime() + quiz.timeLimitMinutes * 60_000);
    }
    isExpired(a, quiz) {
        const exp = this.expiresAt(a, quiz);
        return !!exp && Date.now() > exp.getTime() + GRACE_SECONDS * 1000;
    }
    async cooldownRetryAt(m, quiz, enrolmentId, grants) {
        if (!quiz.cooldownHours)
            return null;
        const last = await m.getRepository(quiz_attempt_entity_1.QuizAttempt).findOne({
            where: { quizId: quiz.id, enrolmentId, status: (0, typeorm_1.In)(['submitted', 'timed_out']) },
            order: { submittedAt: 'DESC' },
        });
        return (0, quiz_attempt_limits_1.cooldownEndsAt)(quiz, last?.submittedAt ?? null, grants);
    }
    async timeOut(m, attempt, quiz) {
        await this.grade(m, attempt, quiz, 'timed_out');
    }
    async grade(m, attempt, quiz, status) {
        const questions = await this.questionsOfAttempt(m, attempt);
        const optRepo = m.getRepository(quiz_question_option_entity_1.QuizQuestionOption);
        const ansRepo = m.getRepository(quiz_attempt_answer_entity_1.QuizAttemptAnswer);
        let earned = 0;
        let correctCount = 0;
        for (const q of questions) {
            const correctIds = (await optRepo.find({ where: { questionId: q.id, isCorrect: true } })).map((o) => o.id);
            const ans = await ansRepo.findOne({ where: { attemptId: attempt.id, questionId: q.id } });
            const given = new Set(ans?.selectedOptionIds ?? []);
            const isCorrect = correctIds.length === given.size && correctIds.every((id) => given.has(id));
            const pts = isCorrect ? q.points : this.partialPoints(q, correctIds, given);
            earned += pts;
            if (isCorrect)
                correctCount += 1;
            if (ans)
                await ansRepo.update({ id: ans.id }, { isCorrect, pointsEarned: String(pts) });
            else
                await ansRepo.save(ansRepo.create({
                    attemptId: attempt.id,
                    questionId: q.id,
                    selectedOptionIds: [],
                    isCorrect,
                    pointsEarned: String(pts),
                }));
        }
        earned = Math.round(earned * 100) / 100;
        const scorePct = attempt.totalPoints > 0 ? Math.round((earned / attempt.totalPoints) * 10000) / 100 : 0;
        const passed = scorePct >= attempt.passMarkPercent;
        const submittedAt = new Date();
        Object.assign(attempt, {
            status,
            earnedPoints: String(earned),
            correctCount,
            scorePercent: String(scorePct),
            passed,
            submittedAt,
            timeSpentSeconds: Math.max(0, Math.round((submittedAt.getTime() - attempt.startedAt.getTime()) / 1000)),
        });
        await m.getRepository(quiz_attempt_entity_1.QuizAttempt).save(attempt);
        await this.rollupCompletion(m, attempt, quiz, passed, scorePct);
    }
    async rollupCompletion(m, attempt, quiz, passed, scorePct) {
        if (!quiz.lessonId)
            return;
        const enrolment = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: attempt.enrolmentId } });
        if (!enrolment || !OPEN_ENROLMENT.includes(enrolment.status))
            return;
        if ((0, enrolment_state_1.isPastValidity)(enrolment) || (await this.quizLessonLocked(m, quiz, enrolment)))
            return;
        const lpRepo = m.getRepository(lesson_progress_entity_1.LessonProgress);
        const lp = await (0, lesson_progress_row_1.lessonProgressRow)(m, {
            enrolmentId: attempt.enrolmentId,
            lessonId: quiz.lessonId,
            userId: attempt.userId,
            courseId: quiz.courseId,
        });
        lp.latestAttemptId = attempt.id;
        lp.bestScorePercent = String(Math.max(Number(lp.bestScorePercent ?? 0), scorePct));
        lp.lastAccessedAt = new Date();
        lp.firstAccessedAt = lp.firstAccessedAt ?? new Date();
        const newlyCompleted = passed && lp.status !== 'completed';
        if (newlyCompleted) {
            lp.status = 'completed';
            lp.completedAt = new Date();
            lp.completionMethod = lp.completionMethod ?? 'quiz_passed';
        }
        await lpRepo.save(lp);
        await this.rollup.recompute(m, attempt.enrolmentId);
        if (newlyCompleted) {
            await this.notifications.create(m, {
                userId: attempt.userId,
                eventKey: 'quiz_passed',
                title: 'Quiz passed',
                body: `You passed ${quiz.title} with ${scorePct}%.`,
                icon: 'check-circle',
                actionUrl: quiz.lessonId ? `/courses/${attempt.enrolmentId}/lessons/${quiz.lessonId}/quiz` : null,
                actionLabel: 'View result',
                metadata: { quiz_id: quiz.id, attempt_id: attempt.id, score_percent: scorePct },
            });
        }
    }
    async openEnrolment(m, userId, courseId) {
        const enrolment = await m.getRepository(enrolment_entity_1.Enrolment).findOne({
            where: { userId, courseId, status: (0, typeorm_1.In)(OPEN_ENROLMENT) },
            order: { status: 'ASC' },
        });
        if (!enrolment)
            throw this.enrolmentNotActive();
        return enrolment;
    }
    async assertAttemptEnrolmentOpen(m, attempt) {
        const enrolment = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: attempt.enrolmentId } });
        if (!enrolment || !OPEN_ENROLMENT.includes(enrolment.status) || (0, enrolment_state_1.isPastValidity)(enrolment))
            throw this.enrolmentNotActive();
        return enrolment;
    }
    async assertQuizUnlocked(m, quiz, enrolment) {
        if (await this.quizLessonLocked(m, quiz, enrolment))
            throw new common_1.ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });
    }
    async quizLessonLocked(m, quiz, enrolment) {
        if (!quiz.lessonId)
            return false;
        const [lesson, course] = await Promise.all([
            m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: quiz.lessonId } }),
            m.getRepository(course_entity_1.Course).findOne({ where: { id: quiz.courseId } }),
        ]);
        if (!lesson || !course)
            throw this.notFound();
        return this.drip.evaluate(await this.drip.contextFor(m, enrolment, course), lesson).locked;
    }
    enrolmentNotActive() {
        return new common_1.ForbiddenException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
    }
    async resultView(m, attempt, quiz) {
        return {
            attempt: {
                id: attempt.id,
                status: attempt.status,
                started_at: attempt.startedAt.toISOString(),
                submitted_at: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
                score_percent: attempt.scorePercent != null ? Number(attempt.scorePercent) : null,
                passed: attempt.passed,
                earned_points: Number(attempt.earnedPoints),
                total_points: attempt.totalPoints,
                pass_mark_percent: attempt.passMarkPercent,
                time_spent_seconds: attempt.timeSpentSeconds,
            },
            results: await this.gradedResults(m, attempt, quiz),
        };
    }
    async submitResult(m, attempt, quiz) {
        const view = await this.resultView(m, attempt, quiz);
        const lesson = quiz.lessonId
            ? await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: quiz.lessonId } })
            : null;
        const enrolment = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: attempt.enrolmentId } });
        let nextLessonId = null;
        const course = lesson && enrolment ? await m.getRepository(course_entity_1.Course).findOne({ where: { id: quiz.courseId } }) : null;
        if (lesson && enrolment && course) {
            const { flat } = await this.drip.contextFor(m, enrolment, course);
            const idx = flat.findIndex((l) => l.id === lesson.id);
            nextLessonId = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1].id : null;
        }
        const finished = await m
            .getRepository(quiz_attempt_entity_1.QuizAttempt)
            .find({ where: { quizId: attempt.quizId, enrolmentId: attempt.enrolmentId, status: (0, typeorm_1.In)(['submitted', 'timed_out']) } });
        return {
            ...view,
            quiz_completion: {
                lesson_completed: !!attempt.passed,
                course_completed: enrolment?.status === 'completed',
                next_lesson_id: nextLessonId,
            },
            retry_info: this.retryInfo(quiz, finished, await (0, quiz_attempt_limits_1.loadQuizGrants)(m, attempt.quizId, attempt.enrolmentId)),
        };
    }
    async gradedResults(m, attempt, quiz) {
        const questions = await this.questionsOfAttempt(m, attempt);
        const optRepo = m.getRepository(quiz_question_option_entity_1.QuizQuestionOption);
        const ansRepo = m.getRepository(quiz_attempt_answer_entity_1.QuizAttemptAnswer);
        const showCorrect = quiz.showCorrectAnswers === 'always' ||
            (quiz.showCorrectAnswers === 'only_after_pass' && !!attempt.passed);
        const rows = [];
        for (const q of questions) {
            const ans = await ansRepo.findOne({ where: { attemptId: attempt.id, questionId: q.id } });
            const allOpts = await optRepo.find({ where: { questionId: q.id }, order: { sortOrder: 'ASC' } });
            const correctIds = allOpts.filter((o) => o.isCorrect).map((o) => o.id);
            rows.push({
                question_id: q.id,
                question_text: q.questionText,
                question_type: q.questionType,
                options: allOpts
                    .filter((o) => showCorrect || (ans?.selectedOptionIds ?? []).includes(o.id))
                    .map((o) => ({ id: o.id, option_text: o.optionText })),
                selected_option_ids: ans?.selectedOptionIds ?? [],
                correct_option_ids: showCorrect ? correctIds : undefined,
                is_correct: showCorrect ? (ans?.isCorrect ?? false) : undefined,
                points_earned: ans?.pointsEarned != null ? Number(ans.pointsEarned) : 0,
                points_possible: q.points,
                explanation: quiz.showExplanations && showCorrect ? q.explanation : undefined,
            });
        }
        return rows;
    }
    retryInfo(quiz, finished, grants) {
        if (finished.some((a) => a.passed) && !quiz.allowRetakeAfterPass)
            return { can_retry: false, reason: 'passed', retry_at: null, attempts_remaining: null };
        const limit = (0, quiz_attempt_limits_1.attemptLimit)(quiz, grants);
        if (limit && finished.length >= limit)
            return { can_retry: false, reason: 'max_attempts_reached', retry_at: null, attempts_remaining: 0 };
        const remaining = limit ? limit - finished.length : null;
        const lastAt = finished.reduce((t, a) => (a.submittedAt && (!t || a.submittedAt.getTime() > t.getTime()) ? a.submittedAt : t), null);
        const retryAt = (0, quiz_attempt_limits_1.cooldownEndsAt)(quiz, lastAt, grants);
        if (retryAt)
            return { can_retry: false, reason: 'cooldown_active', retry_at: retryAt.toISOString(), attempts_remaining: remaining };
        return { can_retry: true, reason: 'eligible', retry_at: null, attempts_remaining: remaining };
    }
};
exports.QuizAttemptService = QuizAttemptService;
exports.QuizAttemptService = QuizAttemptService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        enrolment_rollup_service_1.EnrolmentRollupService,
        notification_service_1.NotificationService,
        drip_service_1.DripService])
], QuizAttemptService);
//# sourceMappingURL=quiz-attempt.service.js.map