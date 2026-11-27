// src/modules/courses/services/quiz.service.ts
import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { KEEP_UPDATED_AT } from '../../../common/keep-updated-at';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { Course } from '../../../entities/tenant/course.entity';
import { Quiz } from '../../../entities/tenant/quiz.entity';
import { QuizQuestion } from '../../../entities/tenant/quiz-question.entity';
import { QuizQuestionOption } from '../../../entities/tenant/quiz-question-option.entity';
import { UpdateQuizDto, UpsertQuestionDto } from '../dto/quiz.dto';
import { cleanQuizSettings, newQuizFields, QUIZ_SETTING_KEYS, quizEntityFields, quizSettingsOf } from '../quiz-settings';

const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'true_false'];

/** One option as sent by the admin; id is set when the option already exists (OP153). */
interface OptionInput {
  id?: string;
  text: string;
  isCorrect: boolean;
}

@Injectable()
export class QuizService {
  constructor(
    private readonly audit: AuditService,
    private readonly tenantDb: TenantDataSourceService,
  ) {}

  async getOrCreateForLesson(lessonId: string, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const lesson = await this.lessonOfTypeQuiz(m, lessonId, false);
      const quizRepo = m.getRepository(Quiz);
      let quiz = await quizRepo.findOne({ where: { lessonId } });
      if (!quiz) {
        quiz = await quizRepo.save(
          quizRepo.create({
            ...(await newQuizFields(m)), // OP160 step 11: the workspace Quiz defaults
            courseId: lesson.courseId,
            lessonId,
            title: lesson.title || 'Quiz',
            createdBy: userId,
          }),
        );
      }
      return this.quizDto(m, quiz);
    });
  }

  async updateConfig(quizId: string, dto: UpdateQuizDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await this.quizForWrite(m, quizId);
      const repo = m.getRepository(Quiz);
      // OP160 step 11: the ten settings follow the same rules as the workspace Quiz defaults.
      const patch: Partial<Quiz> = quizEntityFields(cleanQuizSettings(dto as Record<string, unknown>));
      if (dto.title !== undefined) patch.title = dto.title.trim() || quiz.title;
      if (dto.instructions !== undefined) patch.instructions = dto.instructions?.trim() || null;

      await repo.update({ id: quizId }, patch);
      const now = (await repo.findOne({ where: { id: quizId } }))!;
      // OP71: only the settings that really changed.
      const keys = (Object.keys(patch) as Array<keyof Quiz>).filter((k) => String(quiz[k] ?? '') !== String(now[k] ?? ''));
      if (keys.length) {
        await this.audit.logWith(m, {
          action: 'quiz.settings_updated',
          category: 'quiz',
          entityType: 'quiz',
          entityId: quizId,
          entityLabel: now.title,
          before: Object.fromEntries(keys.map((k) => [k, quiz[k] ?? null])),
          after: Object.fromEntries(keys.map((k) => [k, now[k] ?? null])),
        });
      }
      return this.quizDto(m, now);
    });
  }

  /**
   * OP160 step 11 (user 2a): copies this quiz's ten settings to every other quiz in its course.
   * Questions, title and instructions stay as they are.
   */
  async applyToCourse(quizId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await this.quizForWrite(m, quizId);
      const settings = quizSettingsOf(quiz);
      const others = await this.otherQuizzes(m, quiz);
      if (others.length)
        await m.getRepository(Quiz).update({ id: In(others.map((o) => o.id)) }, quizEntityFields(settings));
      await this.audit.logWith(m, {
        action: 'quiz.settings_applied_to_course',
        category: 'quiz',
        entityType: 'quiz',
        entityId: quiz.id,
        entityLabel: quiz.title,
        after: Object.fromEntries(QUIZ_SETTING_KEYS.map((k) => [k, settings[k]])),
        details: { quizzes_updated: others.length, quiz_ids: others.map((o) => o.id) },
      });
      return { updated: others.length };
    });
  }

  /** The other quizzes of the course whose lesson is not deleted (a deleted lesson's quiz is out of sight). */
  private async otherQuizzes(m: EntityManager, quiz: Quiz): Promise<Array<{ id: string }>> {
    return m.query(
      `SELECT q.id FROM quizzes q JOIN lessons l ON l.id = q.lesson_id AND l.deleted_at IS NULL
       WHERE q.course_id = $1 AND q.id <> $2`,
      [quiz.courseId, quiz.id],
    );
  }

  async addQuestion(quizId: string, dto: UpsertQuestionDto, userId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await this.quizForWrite(m, quizId);
      const qRepo = m.getRepository(QuizQuestion);
      const count = await qRepo.count({ where: { quizId } });
      const fields = this.validateQuestion(dto);
      const question = await qRepo.save(
        qRepo.create({
          quizId,
          questionType: fields.type,
          questionText: fields.text,
          explanation: fields.explanation,
          points: fields.points,
          partialCreditEnabled: fields.partialCredit,
          sortOrder: count,
        }),
      );
      await this.replaceOptions(m, question.id, fields.options);
      await this.syncQuizStats(m, quizId);
      await this.audit.logWith(m, {
        action: 'quiz.question_added',
        category: 'quiz',
        entityType: 'quiz',
        entityId: quizId,
        entityLabel: quiz.title,
        after: { question: fields.text, type: fields.type, points: fields.points },
        details: { question_id: question.id, by: userId },
      });
      return this.quizDto(m, quiz);
    });
  }

  async updateQuestion(quizId: string, questionId: string, dto: UpsertQuestionDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await this.quizForWrite(m, quizId);
      const qRepo = m.getRepository(QuizQuestion);
      const question = await qRepo.findOne({ where: { id: questionId, quizId } });
      if (!question) throw this.questionNotFound();
      const fields = this.validateQuestion(dto);
      await qRepo.update(
        { id: questionId },
        {
          questionType: fields.type,
          questionText: fields.text,
          explanation: fields.explanation,
          points: fields.points,
          partialCreditEnabled: fields.partialCredit,
        },
      );
      await this.replaceOptions(m, questionId, fields.options);
      await this.syncQuizStats(m, quizId);
      await this.audit.logWith(m, {
        action: 'quiz.question_updated',
        category: 'quiz',
        entityType: 'quiz',
        entityId: quizId,
        entityLabel: quiz.title,
        before: { question: question.questionText, type: question.questionType, points: question.points },
        after: { question: fields.text, type: fields.type, points: fields.points },
        details: { question_id: questionId },
      });
      return this.quizDto(m, quiz);
    });
  }

  async deleteQuestion(quizId: string, questionId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await this.quizForWrite(m, quizId);
      const qRepo = m.getRepository(QuizQuestion);
      const question = await qRepo.findOne({ where: { id: questionId, quizId } });
      if (!question) throw this.questionNotFound();
      // OP153 (user 6a): learners' attempts keep their answers to this question, so it stays.
      const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM quiz_attempt_answers WHERE question_id = $1`, [questionId]);
      if (n > 0)
        throw new ConflictException({
          error: {
            code: 'question_answered',
            message: 'Learners have already answered this question, so it cannot be deleted. You can still edit its text and options.',
          },
        });
      await qRepo.delete({ id: questionId });
      await this.audit.logWith(m, {
        action: 'quiz.question_deleted',
        category: 'quiz',
        entityType: 'quiz',
        entityId: quizId,
        entityLabel: quiz.title,
        before: { question: question.questionText, type: question.questionType, points: question.points },
      });
      const rest = await qRepo.find({ where: { quizId }, order: { sortOrder: 'ASC' } });
      let order = 0;
      for (const q of rest) await qRepo.update({ id: q.id }, { sortOrder: order++ });
      await this.syncQuizStats(m, quizId);
      return this.quizDto(m, quiz);
    });
  }

  async reorderQuestions(quizId: string, orderedIds: string[]) {
    return this.tenantDb.runInTenant(async (m) => {
      const quiz = await this.quizForWrite(m, quizId);
      const qRepo = m.getRepository(QuizQuestion);
      const existing = new Set(
        (await qRepo.find({ where: { quizId }, select: { id: true } })).map((q) => q.id),
      );
      let order = 0;
      for (const id of orderedIds) {
        if (existing.has(id)) await qRepo.update({ id, quizId }, { sortOrder: order++, updatedAt: KEEP_UPDATED_AT });
      }
      if (order) {
        await this.audit.logWith(m, { action: 'quiz.questions_reordered', category: 'quiz', entityType: 'quiz', entityId: quizId, entityLabel: quiz.title });
      }
      return this.quizDto(m, quiz);
    });
  }

  private validateQuestion(dto: UpsertQuestionDto) {
    const type = dto.question_type;
    if (!QUESTION_TYPES.includes(type))
      throw new BadRequestException({
        error: { code: 'invalid_question_type', message: 'Unknown question type.' },
      });
    const text = (dto.question_text ?? '').trim();
    if (!text)
      throw new BadRequestException({
        error: { code: 'question_text_required', message: 'Question text is required.' },
      });

    let options: OptionInput[] = (dto.options ?? []).map((o) => ({
      id: o.id,
      text: (o.option_text ?? '').trim(),
      isCorrect: !!o.is_correct,
    }));
    if (type === 'true_false') {
      // Normalise to exactly True / False; honour whichever the author marked correct.
      const t = options.find((o) => /^true$/i.test(o.text));
      const f = options.find((o) => /^false$/i.test(o.text));
      const trueCorrect = t?.isCorrect ?? true;
      options = [
        { id: t?.id, text: 'True', isCorrect: trueCorrect },
        { id: f?.id, text: 'False', isCorrect: !trueCorrect },
      ];
    } else {
      options = options.filter((o) => o.text);
      if (options.length < 2)
        throw new BadRequestException({
          error: { code: 'too_few_options', message: 'Add at least two options.' },
        });
    }
    const correctCount = options.filter((o) => o.isCorrect).length;
    if (correctCount === 0)
      throw new BadRequestException({
        error: { code: 'no_correct_option', message: 'Mark at least one correct option.' },
      });
    if (type === 'single_choice' && correctCount > 1)
      throw new BadRequestException({
        error: { code: 'too_many_correct', message: 'Single-choice questions need exactly one correct option.' },
      });

    return {
      type,
      text,
      explanation: dto.explanation?.trim() || null,
      points: Math.max(1, Math.round(dto.points ?? 1)),
      partialCredit: type === 'multiple_choice' ? !!dto.partial_credit_enabled : false,
      options,
    };
  }

  /**
   * OP153 (user 6a): save a question's options without changing the ids of the ones that stay.
   * Learners' answers point at option ids, so re-creating them (as before) made every earlier answer
   * point at nothing. An option is matched by its id, else by its exact text (older clients); new
   * ones are added. Removing an option a learner picked is refused, before anything changes.
   */
  private async replaceOptions(m: EntityManager, questionId: string, options: OptionInput[]): Promise<void> {
    const optRepo = m.getRepository(QuizQuestionOption);
    const existing = await optRepo.find({ where: { questionId }, order: { sortOrder: 'ASC' } });
    const free = new Map(existing.map((o) => [o.id, o]));
    const matched = options.map((o) => {
      const hit = (o.id && free.get(o.id)) || [...free.values()].find((e) => e.optionText === o.text);
      if (hit) free.delete(hit.id);
      return { ...o, existingId: hit?.id };
    });
    const removed = [...free.keys()];
    if (removed.length) {
      const [{ n }] = await m.query(
        `SELECT count(*)::int AS n FROM quiz_attempt_answers WHERE question_id = $1 AND selected_option_ids && $2::uuid[]`,
        [questionId, removed],
      );
      if (n > 0)
        throw new ConflictException({
          error: {
            code: 'option_picked',
            message: 'Learners picked an option you removed, so it cannot be removed. Change its text or mark it as wrong instead.',
          },
        });
      await optRepo.delete({ id: In(removed) });
    }
    let order = 0;
    for (const o of matched) {
      if (o.existingId) {
        await optRepo.update({ id: o.existingId }, { optionText: o.text, isCorrect: o.isCorrect, sortOrder: order++ });
      } else {
        await optRepo.save(optRepo.create({ questionId, optionText: o.text, isCorrect: o.isCorrect, sortOrder: order++ }));
      }
    }
  }

  private async syncQuizStats(m: EntityManager, quizId: string): Promise<void> {
    const qRepo = m.getRepository(QuizQuestion);
    const questions = await qRepo.find({ where: { quizId } });
    const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);
    await m
      .getRepository(Quiz)
      .update({ id: quizId }, { questionCount: questions.length, totalPoints });
  }

  private async quizDto(m: EntityManager, quiz: Quiz) {
    const questions = await m
      .getRepository(QuizQuestion)
      .find({ where: { quizId: quiz.id }, order: { sortOrder: 'ASC' } });
    const optRepo = m.getRepository(QuizQuestionOption);
    // OP153: which questions learners have met (cannot be deleted) and which options they picked.
    const answered = new Set<string>();
    const picked = new Set<string>();
    if (questions.length) {
      const rows: Array<{ question_id: string; picked: string[] | null }> = await m.query(
        `SELECT a.question_id, array_remove(array_agg(DISTINCT p), NULL) AS picked
         FROM quiz_attempt_answers a LEFT JOIN LATERAL unnest(a.selected_option_ids) p ON true
         WHERE a.question_id = ANY($1::uuid[]) GROUP BY a.question_id`,
        [questions.map((q) => q.id)],
      );
      for (const r of rows) {
        answered.add(r.question_id);
        for (const id of r.picked ?? []) picked.add(id);
      }
    }
    const questionDtos = [];
    for (const q of questions) {
      const opts = await optRepo.find({
        where: { questionId: q.id },
        order: { sortOrder: 'ASC' },
      });
      questionDtos.push({
        id: q.id,
        question_type: q.questionType,
        question_text: q.questionText,
        explanation: q.explanation,
        points: q.points,
        partial_credit_enabled: q.partialCreditEnabled,
        sort_order: q.sortOrder,
        answered: answered.has(q.id),
        options: opts.map((o) => ({
          id: o.id,
          option_text: o.optionText,
          is_correct: o.isCorrect,
          sort_order: o.sortOrder,
          picked: picked.has(o.id),
        })),
      });
    }
    return {
      id: quiz.id,
      course_id: quiz.courseId,
      lesson_id: quiz.lessonId,
      title: quiz.title,
      instructions: quiz.instructions,
      pass_mark_percent: quiz.passMarkPercent,
      randomise_question_order: quiz.randomiseQuestionOrder,
      randomise_option_order: quiz.randomiseOptionOrder,
      max_attempts: quiz.maxAttempts,
      cooldown_hours: quiz.cooldownHours,
      time_limit_minutes: quiz.timeLimitMinutes,
      show_correct_answers: quiz.showCorrectAnswers,
      show_explanations: quiz.showExplanations,
      questions_per_screen: quiz.questionsPerScreen,
      allow_retake_after_pass: quiz.allowRetakeAfterPass,
      question_count: questions.length,
      total_points: questions.reduce((s, q) => s + q.points, 0),
      // OP160 step 11: for "Apply these settings to all quizzes in this course".
      other_quizzes_in_course: (await this.otherQuizzes(m, quiz)).length,
      questions: questionDtos,
    };
  }

  private async lessonOfTypeQuiz(m: EntityManager, lessonId: string, forWrite: boolean) {
    const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId } });
    if (!lesson)
      throw new NotFoundException({
        error: { code: 'lesson_not_found', message: 'Lesson not found.' },
      });
    if (lesson.contentType !== 'quiz')
      throw new ConflictException({
        error: { code: 'lesson_content_type_mismatch', message: 'Lesson is not a quiz.' },
      });
    if (forWrite) await this.assertCourseMutable(m, lesson.courseId);
    return lesson;
  }

  private async quizForWrite(m: EntityManager, quizId: string): Promise<Quiz> {
    const quiz = await m.getRepository(Quiz).findOne({ where: { id: quizId } });
    if (!quiz)
      throw new NotFoundException({
        error: { code: 'quiz_not_found', message: 'Quiz not found.' },
      });
    await this.assertCourseMutable(m, quiz.courseId);
    return quiz;
  }

  private async assertCourseMutable(m: EntityManager, courseId: string): Promise<void> {
    const course = await m
      .getRepository(Course)
      .findOne({ where: { id: courseId }, select: { id: true, status: true } });
    if (course?.status === 'archived')
      throw new GoneException({
        error: { code: 'course_archived', message: 'Archived courses are read-only.' },
      });
  }

  private questionNotFound() {
    return new NotFoundException({
      error: { code: 'question_not_found', message: 'Question not found.' },
    });
  }
}
