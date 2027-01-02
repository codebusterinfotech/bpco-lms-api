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
exports.QuizService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const audit_service_1 = require("../../../common/services/audit.service");
const keep_updated_at_1 = require("../../../common/keep-updated-at");
const lesson_entity_1 = require("../../../entities/tenant/lesson.entity");
const course_entity_1 = require("../../../entities/tenant/course.entity");
const quiz_entity_1 = require("../../../entities/tenant/quiz.entity");
const quiz_question_entity_1 = require("../../../entities/tenant/quiz-question.entity");
const quiz_question_option_entity_1 = require("../../../entities/tenant/quiz-question-option.entity");
const quiz_settings_1 = require("../quiz-settings");
const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'true_false'];
let QuizService = class QuizService {
    audit;
    tenantDb;
    constructor(audit, tenantDb) {
        this.audit = audit;
        this.tenantDb = tenantDb;
    }
    async getOrCreateForLesson(lessonId, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfTypeQuiz(m, lessonId, false);
            const quizRepo = m.getRepository(quiz_entity_1.Quiz);
            let quiz = await quizRepo.findOne({ where: { lessonId } });
            if (!quiz) {
                quiz = await quizRepo.save(quizRepo.create({
                    ...(await (0, quiz_settings_1.newQuizFields)(m)),
                    courseId: lesson.courseId,
                    lessonId,
                    title: lesson.title || 'Quiz',
                    createdBy: userId,
                }));
            }
            return this.quizDto(m, quiz);
        });
    }
    async updateConfig(quizId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await this.quizForWrite(m, quizId);
            const repo = m.getRepository(quiz_entity_1.Quiz);
            const patch = (0, quiz_settings_1.quizEntityFields)((0, quiz_settings_1.cleanQuizSettings)(dto));
            if (dto.title !== undefined)
                patch.title = dto.title.trim() || quiz.title;
            if (dto.instructions !== undefined)
                patch.instructions = dto.instructions?.trim() || null;
            await repo.update({ id: quizId }, patch);
            const now = (await repo.findOne({ where: { id: quizId } }));
            const keys = Object.keys(patch).filter((k) => String(quiz[k] ?? '') !== String(now[k] ?? ''));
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
    async applyToCourse(quizId) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await this.quizForWrite(m, quizId);
            const settings = (0, quiz_settings_1.quizSettingsOf)(quiz);
            const others = await this.otherQuizzes(m, quiz);
            if (others.length)
                await m.getRepository(quiz_entity_1.Quiz).update({ id: (0, typeorm_1.In)(others.map((o) => o.id)) }, (0, quiz_settings_1.quizEntityFields)(settings));
            await this.audit.logWith(m, {
                action: 'quiz.settings_applied_to_course',
                category: 'quiz',
                entityType: 'quiz',
                entityId: quiz.id,
                entityLabel: quiz.title,
                after: Object.fromEntries(quiz_settings_1.QUIZ_SETTING_KEYS.map((k) => [k, settings[k]])),
                details: { quizzes_updated: others.length, quiz_ids: others.map((o) => o.id) },
            });
            return { updated: others.length };
        });
    }
    async otherQuizzes(m, quiz) {
        return m.query(`SELECT q.id FROM quizzes q JOIN lessons l ON l.id = q.lesson_id AND l.deleted_at IS NULL
       WHERE q.course_id = $1 AND q.id <> $2`, [quiz.courseId, quiz.id]);
    }
    async addQuestion(quizId, dto, userId) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await this.quizForWrite(m, quizId);
            const qRepo = m.getRepository(quiz_question_entity_1.QuizQuestion);
            const count = await qRepo.count({ where: { quizId } });
            const fields = this.validateQuestion(dto);
            const question = await qRepo.save(qRepo.create({
                quizId,
                questionType: fields.type,
                questionText: fields.text,
                explanation: fields.explanation,
                points: fields.points,
                partialCreditEnabled: fields.partialCredit,
                sortOrder: count,
            }));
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
    async updateQuestion(quizId, questionId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await this.quizForWrite(m, quizId);
            const qRepo = m.getRepository(quiz_question_entity_1.QuizQuestion);
            const question = await qRepo.findOne({ where: { id: questionId, quizId } });
            if (!question)
                throw this.questionNotFound();
            const fields = this.validateQuestion(dto);
            await qRepo.update({ id: questionId }, {
                questionType: fields.type,
                questionText: fields.text,
                explanation: fields.explanation,
                points: fields.points,
                partialCreditEnabled: fields.partialCredit,
            });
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
    async deleteQuestion(quizId, questionId) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await this.quizForWrite(m, quizId);
            const qRepo = m.getRepository(quiz_question_entity_1.QuizQuestion);
            const question = await qRepo.findOne({ where: { id: questionId, quizId } });
            if (!question)
                throw this.questionNotFound();
            const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM quiz_attempt_answers WHERE question_id = $1`, [questionId]);
            if (n > 0)
                throw new common_1.ConflictException({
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
            for (const q of rest)
                await qRepo.update({ id: q.id }, { sortOrder: order++ });
            await this.syncQuizStats(m, quizId);
            return this.quizDto(m, quiz);
        });
    }
    async reorderQuestions(quizId, orderedIds) {
        return this.tenantDb.runInTenant(async (m) => {
            const quiz = await this.quizForWrite(m, quizId);
            const qRepo = m.getRepository(quiz_question_entity_1.QuizQuestion);
            const existing = new Set((await qRepo.find({ where: { quizId }, select: { id: true } })).map((q) => q.id));
            let order = 0;
            for (const id of orderedIds) {
                if (existing.has(id))
                    await qRepo.update({ id, quizId }, { sortOrder: order++, updatedAt: keep_updated_at_1.KEEP_UPDATED_AT });
            }
            if (order) {
                await this.audit.logWith(m, { action: 'quiz.questions_reordered', category: 'quiz', entityType: 'quiz', entityId: quizId, entityLabel: quiz.title });
            }
            return this.quizDto(m, quiz);
        });
    }
    validateQuestion(dto) {
        const type = dto.question_type;
        if (!QUESTION_TYPES.includes(type))
            throw new common_1.BadRequestException({
                error: { code: 'invalid_question_type', message: 'Unknown question type.' },
            });
        const text = (dto.question_text ?? '').trim();
        if (!text)
            throw new common_1.BadRequestException({
                error: { code: 'question_text_required', message: 'Question text is required.' },
            });
        let options = (dto.options ?? []).map((o) => ({
            id: o.id,
            text: (o.option_text ?? '').trim(),
            isCorrect: !!o.is_correct,
        }));
        if (type === 'true_false') {
            const t = options.find((o) => /^true$/i.test(o.text));
            const f = options.find((o) => /^false$/i.test(o.text));
            const trueCorrect = t?.isCorrect ?? true;
            options = [
                { id: t?.id, text: 'True', isCorrect: trueCorrect },
                { id: f?.id, text: 'False', isCorrect: !trueCorrect },
            ];
        }
        else {
            options = options.filter((o) => o.text);
            if (options.length < 2)
                throw new common_1.BadRequestException({
                    error: { code: 'too_few_options', message: 'Add at least two options.' },
                });
        }
        const correctCount = options.filter((o) => o.isCorrect).length;
        if (correctCount === 0)
            throw new common_1.BadRequestException({
                error: { code: 'no_correct_option', message: 'Mark at least one correct option.' },
            });
        if (type === 'single_choice' && correctCount > 1)
            throw new common_1.BadRequestException({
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
    async replaceOptions(m, questionId, options) {
        const optRepo = m.getRepository(quiz_question_option_entity_1.QuizQuestionOption);
        const existing = await optRepo.find({ where: { questionId }, order: { sortOrder: 'ASC' } });
        const free = new Map(existing.map((o) => [o.id, o]));
        const matched = options.map((o) => {
            const hit = (o.id && free.get(o.id)) || [...free.values()].find((e) => e.optionText === o.text);
            if (hit)
                free.delete(hit.id);
            return { ...o, existingId: hit?.id };
        });
        const removed = [...free.keys()];
        if (removed.length) {
            const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM quiz_attempt_answers WHERE question_id = $1 AND selected_option_ids && $2::uuid[]`, [questionId, removed]);
            if (n > 0)
                throw new common_1.ConflictException({
                    error: {
                        code: 'option_picked',
                        message: 'Learners picked an option you removed, so it cannot be removed. Change its text or mark it as wrong instead.',
                    },
                });
            await optRepo.delete({ id: (0, typeorm_1.In)(removed) });
        }
        let order = 0;
        for (const o of matched) {
            if (o.existingId) {
                await optRepo.update({ id: o.existingId }, { optionText: o.text, isCorrect: o.isCorrect, sortOrder: order++ });
            }
            else {
                await optRepo.save(optRepo.create({ questionId, optionText: o.text, isCorrect: o.isCorrect, sortOrder: order++ }));
            }
        }
    }
    async syncQuizStats(m, quizId) {
        const qRepo = m.getRepository(quiz_question_entity_1.QuizQuestion);
        const questions = await qRepo.find({ where: { quizId } });
        const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);
        await m
            .getRepository(quiz_entity_1.Quiz)
            .update({ id: quizId }, { questionCount: questions.length, totalPoints });
    }
    async quizDto(m, quiz) {
        const questions = await m
            .getRepository(quiz_question_entity_1.QuizQuestion)
            .find({ where: { quizId: quiz.id }, order: { sortOrder: 'ASC' } });
        const optRepo = m.getRepository(quiz_question_option_entity_1.QuizQuestionOption);
        const answered = new Set();
        const picked = new Set();
        if (questions.length) {
            const rows = await m.query(`SELECT a.question_id, array_remove(array_agg(DISTINCT p), NULL) AS picked
         FROM quiz_attempt_answers a LEFT JOIN LATERAL unnest(a.selected_option_ids) p ON true
         WHERE a.question_id = ANY($1::uuid[]) GROUP BY a.question_id`, [questions.map((q) => q.id)]);
            for (const r of rows) {
                answered.add(r.question_id);
                for (const id of r.picked ?? [])
                    picked.add(id);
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
            other_quizzes_in_course: (await this.otherQuizzes(m, quiz)).length,
            questions: questionDtos,
        };
    }
    async lessonOfTypeQuiz(m, lessonId, forWrite) {
        const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: lessonId } });
        if (!lesson)
            throw new common_1.NotFoundException({
                error: { code: 'lesson_not_found', message: 'Lesson not found.' },
            });
        if (lesson.contentType !== 'quiz')
            throw new common_1.ConflictException({
                error: { code: 'lesson_content_type_mismatch', message: 'Lesson is not a quiz.' },
            });
        if (forWrite)
            await this.assertCourseMutable(m, lesson.courseId);
        return lesson;
    }
    async quizForWrite(m, quizId) {
        const quiz = await m.getRepository(quiz_entity_1.Quiz).findOne({ where: { id: quizId } });
        if (!quiz)
            throw new common_1.NotFoundException({
                error: { code: 'quiz_not_found', message: 'Quiz not found.' },
            });
        await this.assertCourseMutable(m, quiz.courseId);
        return quiz;
    }
    async assertCourseMutable(m, courseId) {
        const course = await m
            .getRepository(course_entity_1.Course)
            .findOne({ where: { id: courseId }, select: { id: true, status: true } });
        if (course?.status === 'archived')
            throw new common_1.GoneException({
                error: { code: 'course_archived', message: 'Archived courses are read-only.' },
            });
    }
    questionNotFound() {
        return new common_1.NotFoundException({
            error: { code: 'question_not_found', message: 'Question not found.' },
        });
    }
};
exports.QuizService = QuizService;
exports.QuizService = QuizService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [audit_service_1.AuditService,
        tenant_data_source_factory_1.TenantDataSourceService])
], QuizService);
//# sourceMappingURL=quiz.service.js.map