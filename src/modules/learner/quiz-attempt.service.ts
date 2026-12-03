// src/modules/learner/quiz-attempt.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EntityManager, In, LessThanOrEqual } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Quiz } from '../../entities/tenant/quiz.entity';
import { QuizQuestion } from '../../entities/tenant/quiz-question.entity';
import { QuizQuestionOption } from '../../entities/tenant/quiz-question-option.entity';
import { QuizAttempt } from '../../entities/tenant/quiz-attempt.entity';
import { QuizAttemptAnswer } from '../../entities/tenant/quiz-attempt-answer.entity';
import { QuizAttemptFlag } from '../../entities/tenant/quiz-attempt-flag.entity';
import { Course } from '../../entities/tenant/course.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { DripService } from '../enrolments/drip.service';
import { EnrolmentRollupService } from '../enrolments/enrolment-rollup.service';
import { NotificationService } from '../notifications/notification.service';
import { seededShuffle } from './seeded-shuffle';
import { attemptLimit, cooldownEndsAt, loadQuizGrants, QuizGrants } from './quiz-attempt-limits';
import { isPastValidity } from './enrolment-state';

const GRACE_SECONDS = 30;
/** A quiz can be taken only on these; a cancelled or expired enrolment is closed. */
const OPEN_ENROLMENT = ['active', 'completed'];

interface AnswerInput {
  question_id: string;
  selected_option_ids: string[];
}

@Injectable()
export class QuizAttemptService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly rollup: EnrolmentRollupService,
    private readonly notifications: NotificationService,
    private readonly drip: DripService,
  ) {}

  // ---- start ----------------------------------------------------------------

  async start(quizId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await m.getRepository(Quiz).findOne({ where: { id: quizId } });
      if (!quiz) throw this.notFound();

      const questions = await m
        .getRepository(QuizQuestion)
        .find({ where: { quizId }, order: { sortOrder: 'ASC' } });
      if (questions.length === 0)
        throw new UnprocessableEntityException({
          error: { code: 'quiz_has_no_questions', message: 'This quiz has no questions.' },
        });

      const enrolment = await this.openEnrolment(m, userId, quiz.courseId);
      if (isPastValidity(enrolment)) throw this.enrolmentNotActive(); // OP179: past the end date
      // SEC67: one start at a time per enrolment. Without this lock, starts sent together each saw
      // "no open attempt" and "0 used", and got past max attempts and the cooldown.
      await m.query(`SELECT id FROM enrolments WHERE id = $1 FOR UPDATE`, [enrolment.id]);
      await this.assertQuizUnlocked(m, quiz, enrolment);
      const attemptRepo = m.getRepository(QuizAttempt);
      // OP160 (user 1a): a retake after a pass only when the quiz allows it ("Allow retakes after passing").
      if (!quiz.allowRetakeAfterPass) {
        const passed = await attemptRepo.count({ where: { quizId, enrolmentId: enrolment.id, passed: true } });
        if (passed)
          throw new ConflictException({
            error: { code: 'already_passed', message: 'You have already passed this quiz.' },
          });
      }

      // resume guard: an in-progress attempt blocks a new one (unless it timed out)
      // LF86: attempts belong to an enrolment. A re-enrolment is a fresh quiz history (re-enrol
      // keeps no quiz lessons, DEC-107), so the old enrolment's attempts and cooldown do not count.
      const open = await attemptRepo.findOne({ where: { quizId, enrolmentId: enrolment.id, status: 'in_progress' } });
      if (open) {
        if (!this.isExpired(open, quiz)) {
          throw new ConflictException({
            error: {
              code: 'already_in_progress',
              message: 'An attempt is already in progress.',
              // The client resumes the open attempt from this id (spec §4 Resume).
              details: { attempt_id: open.id },
            },
          });
        }
        await this.timeOut(m, open, quiz); // lazily finalise the stale one, then allow a new attempt
      }

      const used = await attemptRepo.count({
        where: { quizId, enrolmentId: enrolment.id, status: In(['submitted', 'timed_out']) },
      });
      // OP160: the limit counts the extra attempts an admin gave ("Give one more attempt").
      const grants = await loadQuizGrants(m, quizId, enrolment.id);
      const limit = attemptLimit(quiz, grants);
      if (limit && used >= limit)
        throw new ConflictException({
          error: { code: 'max_attempts_exceeded', message: 'No attempts remaining.' },
        });

      const cooldownRetryAt = await this.cooldownRetryAt(m, quiz, enrolment.id, grants);
      if (cooldownRetryAt)
        throw new ConflictException({
          error: {
            code: 'cooldown_active',
            message: 'Please wait before retrying.',
            details: { retry_at: cooldownRetryAt.toISOString() },
          },
        });

      const totalPoints = questions.reduce((s, q) => s + q.points, 0);
      const attempt = await attemptRepo.save(
        attemptRepo.create({
          quizId,
          userId,
          enrolmentId: enrolment.id,
          attemptNumber: used + 1,
          totalQuestions: questions.length,
          totalPoints,
          passMarkPercent: quiz.passMarkPercent,
          status: 'in_progress',
        }),
      );

      return {
        attempt: this.attemptHeader(attempt, quiz),
        questions: await this.questionsForTaking(m, questions, quiz, attempt.id),
      };
    });
  }

  // ---- get (resume / result) ------------------------------------------------

  async get(attemptId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { attempt, quiz } = await this.loadAttempt(m, attemptId, userId);

      if (attempt.status === 'in_progress' && this.isExpired(attempt, quiz)) {
        await this.timeOut(m, attempt, quiz);
      }

      if (attempt.status === 'in_progress') {
        const questions = await this.questionsOfAttempt(m, attempt);
        const answers = await m.getRepository(QuizAttemptAnswer).find({ where: { attemptId } });
        const byQ = new Map(answers.map((a) => [a.questionId, a.selectedOptionIds]));
        const flags = await m.getRepository(QuizAttemptFlag).find({ where: { attemptId } });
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

  // ---- save answers ---------------------------------------------------------

  async saveAnswers(attemptId: string, userId: string, answers: AnswerInput[]) {
    return this.tenantDb.runInTenant(async (m) => {
      const { attempt, quiz } = await this.loadAttempt(m, attemptId, userId, true);
      this.assertInProgress(attempt);
      const enrolment = await this.assertAttemptEnrolmentOpen(m, attempt);
      await this.assertQuizUnlocked(m, quiz, enrolment); // OP179: as at start
      if (this.isExpired(attempt, quiz)) {
        await this.timeOut(m, attempt, quiz);
        throw new ConflictException({
          error: { code: 'time_limit_exceeded', message: 'The time limit was exceeded.' },
        });
      }

      const questions = await m.getRepository(QuizQuestion).find({ where: { quizId: attempt.quizId } });
      const qIds = new Set(questions.map((q) => q.id));
      const optRepo = m.getRepository(QuizQuestionOption);
      const ansRepo = m.getRepository(QuizAttemptAnswer);

      for (const a of answers ?? []) {
        if (!qIds.has(a.question_id))
          throw new BadRequestException({
            error: { code: 'validation_error', message: 'Question does not belong to this quiz.' },
          });
        const selected = Array.isArray(a.selected_option_ids) ? a.selected_option_ids : [];
        if (selected.length) {
          const valid = await optRepo.count({ where: { questionId: a.question_id, id: In(selected) } });
          if (valid !== selected.length)
            throw new BadRequestException({
              error: { code: 'validation_error', message: 'Option does not belong to the question.' },
            });
        }
        const existing = await ansRepo.findOne({
          where: { attemptId, questionId: a.question_id },
        });
        if (existing) await ansRepo.update({ id: existing.id }, { selectedOptionIds: selected });
        else await ansRepo.save(ansRepo.create({ attemptId, questionId: a.question_id, selectedOptionIds: selected }));
      }
    });
  }

  // ---- flag -----------------------------------------------------------------

  async flag(attemptId: string, userId: string, questionId: string, flagged: boolean) {
    return this.tenantDb.runInTenant(async (m) => {
      const { attempt } = await this.loadAttempt(m, attemptId, userId, true);
      this.assertInProgress(attempt);
      const belongs = await m
        .getRepository(QuizQuestion)
        .count({ where: { id: questionId, quizId: attempt.quizId } });
      if (!belongs)
        throw new BadRequestException({
          error: { code: 'validation_error', message: 'Question does not belong to this quiz.' },
        });
      const repo = m.getRepository(QuizAttemptFlag);
      const existing = await repo.findOne({ where: { attemptId, questionId } });
      if (flagged && !existing) await repo.save(repo.create({ attemptId, questionId }));
      if (!flagged && existing) await repo.delete({ id: existing.id });
      const flags = await repo.find({ where: { attemptId } });
      return { flagged_question_ids: flags.map((f) => f.questionId) };
    });
  }

  // ---- submit ---------------------------------------------------------------

  async submit(attemptId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const { attempt, quiz } = await this.loadAttempt(m, attemptId, userId);
      if (attempt.status !== 'in_progress') {
        // idempotent: return the already-scored result
        return this.submitResult(m, attempt, quiz);
      }
      const enrolment = await this.assertAttemptEnrolmentOpen(m, attempt);
      await this.assertQuizUnlocked(m, quiz, enrolment); // OP179: as at start
      await this.grade(m, attempt, quiz, 'submitted');
      return this.submitResult(m, attempt, quiz);
    });
  }

  // ---- history --------------------------------------------------------------

  async list(quizId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await m.getRepository(Quiz).findOne({ where: { id: quizId } });
      if (!quiz) throw this.notFound();
      // LF86: the history of the learner's current enrolment on this course (open one first, else the latest).
      const current = await m.getRepository(Enrolment).findOne({
        where: { userId, courseId: quiz.courseId, status: In(OPEN_ENROLMENT) },
        order: { status: 'ASC' },
      }) ?? await m.getRepository(Enrolment).findOne({ where: { userId, courseId: quiz.courseId }, order: { enrolledAt: 'DESC' } });
      const attempts = current
        ? await m.getRepository(QuizAttempt).find({ where: { quizId, userId, enrolmentId: current.id }, order: { attemptNumber: 'ASC' } })
        : [];
      const finished = attempts.filter((a) => a.status === 'submitted' || a.status === 'timed_out');
      const best = finished.reduce<QuizAttempt | null>(
        (b, a) => (Number(a.scorePercent ?? 0) > Number(b?.scorePercent ?? -1) ? a : b),
        null,
      );
      const passedCount = finished.filter((a) => a.passed).length;
      const grants = current ? await loadQuizGrants(m, quizId, current.id) : { count: 0, lastAt: null };
      const limit = attemptLimit(quiz, grants);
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

  // ---- helpers --------------------------------------------------------------

  private notFound() {
    return new NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
  }
  private assertInProgress(a: QuizAttempt) {
    if (a.status !== 'in_progress')
      throw new ConflictException({
        error: { code: 'attempt_not_in_progress', message: 'This attempt is no longer in progress.' },
      });
  }

  private async loadAttempt(m: EntityManager, attemptId: string, userId: string, ownerOnly = false) {
    const attempt = await m.getRepository(QuizAttempt).findOne({ where: { id: attemptId } });
    if (!attempt) throw this.notFound();
    if (ownerOnly && attempt.userId !== userId)
      throw new ForbiddenException({ error: { code: 'forbidden', message: 'Not your attempt.' } });
    if (attempt.userId !== userId)
      throw new ForbiddenException({ error: { code: 'forbidden', message: 'Not your attempt.' } });
    const quiz = await m.getRepository(Quiz).findOne({ where: { id: attempt.quizId } });
    if (!quiz) throw this.notFound();
    return { attempt, quiz };
  }

  /**
   * OP154: the questions an attempt had: those that existed when it started. A question added later
   * was never shown to the learner, so it is not resumed, graded (its points are not in the attempt's
   * total) or listed in that attempt's review.
   */
  private questionsOfAttempt(m: EntityManager, attempt: QuizAttempt): Promise<QuizQuestion[]> {
    return m.getRepository(QuizQuestion).find({
      where: { quizId: attempt.quizId, createdAt: LessThanOrEqual(attempt.startedAt) },
      order: { sortOrder: 'ASC' },
    });
  }

  private attemptHeader(a: QuizAttempt, quiz: Quiz) {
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
      // OP154: the retake dialog says whether the order changes, instead of a "shared bank" there is not.
      randomise_question_order: quiz.randomiseQuestionOrder,
      randomise_option_order: quiz.randomiseOptionOrder,
    };
  }

  /** LF10: randomise order per attempt (seeded by the attempt id, so a resumed attempt keeps its order). */
  private async questionsForTaking(m: EntityManager, questions: QuizQuestion[], quiz: Quiz, attemptId: string) {
    const optRepo = m.getRepository(QuizQuestionOption);
    const out = [];
    const ordered = quiz.randomiseQuestionOrder ? seededShuffle(questions, attemptId) : questions;
    for (const q of ordered) {
      const sorted = await optRepo.find({ where: { questionId: q.id }, order: { sortOrder: 'ASC' } });
      const opts = quiz.randomiseOptionOrder ? seededShuffle(sorted, `${attemptId}:${q.id}`) : sorted;
      out.push({
        id: q.id,
        question_text: q.questionText,
        question_type: q.questionType,
        points: q.points,
        options: opts.map((o) => ({ id: o.id, option_text: o.optionText })), // no is_correct
      });
    }
    return out;
  }

  /**
   * LF11 (user 2026-11-05, option a): on a multiple-answer question with partial credit, each right
   * tick earns its share of the points and each wrong tick takes one share away, never below 0.
   * Kept to 2 decimals (points_earned is numeric). Without partial credit a not-fully-right answer is 0.
   */
  private partialPoints(q: QuizQuestion, correctIds: string[], given: Set<string>): number {
    if (!q.partialCreditEnabled || q.questionType !== 'multiple_choice' || !correctIds.length) return 0;
    const right = correctIds.filter((id) => given.has(id)).length;
    const wrong = given.size - right;
    const share = q.points / correctIds.length;
    return Math.max(0, Math.round((right - wrong) * share * 100) / 100);
  }

  private expiresAt(a: QuizAttempt, quiz: Quiz): Date | null {
    if (!quiz.timeLimitMinutes) return null;
    return new Date(a.startedAt.getTime() + quiz.timeLimitMinutes * 60_000);
  }
  private isExpired(a: QuizAttempt, quiz: Quiz): boolean {
    const exp = this.expiresAt(a, quiz);
    return !!exp && Date.now() > exp.getTime() + GRACE_SECONDS * 1000;
  }

  private async cooldownRetryAt(m: EntityManager, quiz: Quiz, enrolmentId: string, grants: QuizGrants): Promise<Date | null> {
    if (!quiz.cooldownHours) return null;
    const last = await m.getRepository(QuizAttempt).findOne({
      where: { quizId: quiz.id, enrolmentId, status: In(['submitted', 'timed_out']) },
      order: { submittedAt: 'DESC' },
    });
    return cooldownEndsAt(quiz, last?.submittedAt ?? null, grants);
  }

  private async timeOut(m: EntityManager, attempt: QuizAttempt, quiz: Quiz): Promise<void> {
    await this.grade(m, attempt, quiz, 'timed_out');
  }

  /** Server-authoritative all-or-nothing grading; persists results + rollup. */
  private async grade(m: EntityManager, attempt: QuizAttempt, quiz: Quiz, status: 'submitted' | 'timed_out') {
    const questions = await this.questionsOfAttempt(m, attempt);
    const optRepo = m.getRepository(QuizQuestionOption);
    const ansRepo = m.getRepository(QuizAttemptAnswer);

    let earned = 0;
    let correctCount = 0;
    for (const q of questions) {
      const correctIds = (await optRepo.find({ where: { questionId: q.id, isCorrect: true } })).map((o) => o.id);
      const ans = await ansRepo.findOne({ where: { attemptId: attempt.id, questionId: q.id } });
      const given = new Set(ans?.selectedOptionIds ?? []);
      const isCorrect = correctIds.length === given.size && correctIds.every((id) => given.has(id));
      const pts = isCorrect ? q.points : this.partialPoints(q, correctIds, given);
      earned += pts;
      if (isCorrect) correctCount += 1;
      if (ans) await ansRepo.update({ id: ans.id }, { isCorrect, pointsEarned: String(pts) });
      else
        await ansRepo.save(
          ansRepo.create({
            attemptId: attempt.id,
            questionId: q.id,
            selectedOptionIds: [],
            isCorrect,
            pointsEarned: String(pts),
          }),
        );
    }
    earned = Math.round(earned * 100) / 100; // OP152: part points add up without float noise (0.1 + 0.2)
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
    await m.getRepository(QuizAttempt).save(attempt);

    await this.rollupCompletion(m, attempt, quiz, passed, scorePct);
  }

  /** On pass, mark the quiz lesson complete + recompute the enrolment. */
  private async rollupCompletion(m: EntityManager, attempt: QuizAttempt, quiz: Quiz, passed: boolean, scorePct: number) {
    if (!quiz.lessonId) return;
    // An attempt left open at cancellation can still time out: it must not add progress.
    const enrolment = await m.getRepository(Enrolment).findOne({ where: { id: attempt.enrolmentId } });
    if (!enrolment || !OPEN_ENROLMENT.includes(enrolment.status)) return;
    // OP179: an attempt graded by its time limit (on opening it) after the end date passed or after
    // its lesson locked keeps its score but adds no progress; save and submit refuse these cases.
    if (isPastValidity(enrolment) || (await this.quizLessonLocked(m, quiz, enrolment))) return;
    const lpRepo = m.getRepository(LessonProgress);
    let lp = await lpRepo.findOne({ where: { enrolmentId: attempt.enrolmentId, lessonId: quiz.lessonId } });
    if (!lp)
      lp = lpRepo.create({
        enrolmentId: attempt.enrolmentId,
        lessonId: quiz.lessonId,
        userId: attempt.userId,
        courseId: quiz.courseId,
        status: 'in_progress',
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

    // Shared rollup maintains module_progress + enrolment + course_completed.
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

  /**
   * The learner's enrolment on this course. Never creates one: only an admin's assignment
   * enrols someone, so a cancellation stays cancelled (SEC41). A finished course can be retaken.
   */
  private async openEnrolment(m: EntityManager, userId: string, courseId: string): Promise<Enrolment> {
    const enrolment = await m.getRepository(Enrolment).findOne({
      where: { userId, courseId, status: In(OPEN_ENROLMENT) },
      order: { status: 'ASC' }, // 'active' before 'completed'
    });
    if (!enrolment) throw this.enrolmentNotActive();
    return enrolment;
  }

  /** The attempt's enrolment, while it is open and not past its end date (OP179). */
  private async assertAttemptEnrolmentOpen(m: EntityManager, attempt: QuizAttempt): Promise<Enrolment> {
    const enrolment = await m.getRepository(Enrolment).findOne({ where: { id: attempt.enrolmentId } });
    if (!enrolment || !OPEN_ENROLMENT.includes(enrolment.status) || isPastValidity(enrolment)) throw this.enrolmentNotActive();
    return enrolment;
  }

  /** A quiz lesson locks like any other lesson. A course-level quiz has no lesson to lock. */
  private async assertQuizUnlocked(m: EntityManager, quiz: Quiz, enrolment: Enrolment): Promise<void> {
    if (await this.quizLessonLocked(m, quiz, enrolment))
      throw new ConflictException({ error: { code: 'lesson_locked', message: 'This lesson is locked.' } });
  }

  private async quizLessonLocked(m: EntityManager, quiz: Quiz, enrolment: Enrolment): Promise<boolean> {
    if (!quiz.lessonId) return false;
    const [lesson, course] = await Promise.all([
      m.getRepository(Lesson).findOne({ where: { id: quiz.lessonId } }),
      m.getRepository(Course).findOne({ where: { id: quiz.courseId } }),
    ]);
    if (!lesson || !course) throw this.notFound();
    return this.drip.evaluate(await this.drip.contextFor(m, enrolment, course), lesson).locked;
  }

  private enrolmentNotActive() {
    return new ForbiddenException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
  }

  private async resultView(m: EntityManager, attempt: QuizAttempt, quiz: Quiz) {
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

  private async submitResult(m: EntityManager, attempt: QuizAttempt, quiz: Quiz) {
    const view = await this.resultView(m, attempt, quiz);
    const lesson = quiz.lessonId
      ? await m.getRepository(Lesson).findOne({ where: { id: quiz.lessonId } })
      : null;
    const enrolment = await m.getRepository(Enrolment).findOne({ where: { id: attempt.enrolmentId } });
    // OP160: the next lesson in course order (module order, then lesson order inside the module),
    // the same one the lesson page's Next button opens. Sorting all lessons by their own position
    // mixed modules up, so Continue often went to the wrong lesson or back to the course page.
    let nextLessonId: string | null = null;
    const course = lesson && enrolment ? await m.getRepository(Course).findOne({ where: { id: quiz.courseId } }) : null;
    if (lesson && enrolment && course) {
      const { flat } = await this.drip.contextFor(m, enrolment, course);
      const idx = flat.findIndex((l) => l.id === lesson.id);
      nextLessonId = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1].id : null;
    }
    const finished = await m
      .getRepository(QuizAttempt)
      .find({ where: { quizId: attempt.quizId, enrolmentId: attempt.enrolmentId, status: In(['submitted', 'timed_out']) } });
    return {
      ...view,
      quiz_completion: {
        lesson_completed: !!attempt.passed,
        course_completed: enrolment?.status === 'completed',
        next_lesson_id: nextLessonId,
      },
      retry_info: this.retryInfo(quiz, finished, await loadQuizGrants(m, attempt.quizId, attempt.enrolmentId)),
    };
  }

  /** Result rows, gated by show_correct_answers / show_explanations. */
  private async gradedResults(m: EntityManager, attempt: QuizAttempt, quiz: Quiz) {
    const questions = await this.questionsOfAttempt(m, attempt);
    const optRepo = m.getRepository(QuizQuestionOption);
    const ansRepo = m.getRepository(QuizAttemptAnswer);
    const showCorrect =
      quiz.showCorrectAnswers === 'always' ||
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
        // LF13: options in words for the learner's review. When answers are hidden only the options
        // they picked are listed, so nothing points at the right one (SEC39); never an is_correct flag.
        options: allOpts
          .filter((o) => showCorrect || (ans?.selectedOptionIds ?? []).includes(o.id))
          .map((o) => ({ id: o.id, option_text: o.optionText })),
        selected_option_ids: ans?.selectedOptionIds ?? [],
        correct_option_ids: showCorrect ? correctIds : undefined,
        is_correct: showCorrect ? (ans?.isCorrect ?? false) : undefined,
        points_earned: ans?.pointsEarned != null ? Number(ans.pointsEarned) : 0,
        points_possible: q.points,
        // OP160 (user 5a): an explanation gives the answer away, so it shows only with the correct answers.
        explanation: quiz.showExplanations && showCorrect ? q.explanation : undefined,
      });
    }
    return rows;
  }

  private retryInfo(quiz: Quiz, finished: QuizAttempt[], grants: QuizGrants) {
    // OP160: after a pass, retakes follow "Allow retakes after passing"; when on, the usual limits apply.
    if (finished.some((a) => a.passed) && !quiz.allowRetakeAfterPass)
      return { can_retry: false, reason: 'passed', retry_at: null, attempts_remaining: null };
    // OP160: extra attempts an admin gave count towards the limit and lift the cooldown.
    const limit = attemptLimit(quiz, grants);
    if (limit && finished.length >= limit)
      return { can_retry: false, reason: 'max_attempts_reached', retry_at: null, attempts_remaining: 0 };
    const remaining = limit ? limit - finished.length : null;
    const lastAt = finished.reduce<Date | null>(
      (t, a) => (a.submittedAt && (!t || a.submittedAt.getTime() > t.getTime()) ? a.submittedAt : t),
      null,
    );
    const retryAt = cooldownEndsAt(quiz, lastAt, grants);
    if (retryAt)
      return { can_retry: false, reason: 'cooldown_active', retry_at: retryAt.toISOString(), attempts_remaining: remaining };
    return { can_retry: true, reason: 'eligible', retry_at: null, attempts_remaining: remaining };
  }
}
