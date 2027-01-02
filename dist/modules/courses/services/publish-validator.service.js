"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublishValidatorService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const course_entity_1 = require("../../../entities/tenant/course.entity");
const course_module_entity_1 = require("../../../entities/tenant/course-module.entity");
const lesson_entity_1 = require("../../../entities/tenant/lesson.entity");
const lesson_text_entity_1 = require("../../../entities/tenant/lesson-text.entity");
const lesson_video_entity_1 = require("../../../entities/tenant/lesson-video.entity");
const lesson_pdf_entity_1 = require("../../../entities/tenant/lesson-pdf.entity");
const lesson_audio_entity_1 = require("../../../entities/tenant/lesson-audio.entity");
const lesson_image_gallery_entity_1 = require("../../../entities/tenant/lesson-image-gallery.entity");
const lesson_youtube_entity_1 = require("../../../entities/tenant/lesson-youtube.entity");
const lesson_external_link_entity_1 = require("../../../entities/tenant/lesson-external-link.entity");
const quiz_entity_1 = require("../../../entities/tenant/quiz.entity");
const quiz_question_entity_1 = require("../../../entities/tenant/quiz-question.entity");
const quiz_question_option_entity_1 = require("../../../entities/tenant/quiz-question-option.entity");
const course_storage_1 = require("./course-storage");
const REQUIRED_CONTENT_FIELD = {
    video: 'video',
    pdf: 'pdf',
    audio: 'audio',
    text: 'content_html',
    image_gallery: 'images',
    youtube: 'youtube_video_id',
    external_link: 'external_url',
};
let PublishValidatorService = class PublishValidatorService {
    async validate(m, courseId) {
        const blocking = [];
        const warnings = [];
        const course = await m.getRepository(course_entity_1.Course).findOne({
            where: { id: courseId },
            select: {
                title: true,
                shortDescription: true,
                fullDescription: true,
                coverImageStorageKey: true,
                categoryId: true,
                ownerId: true,
                dripMode: true,
                scheduleGranularity: true,
                scheduleDateMode: true,
                estimatedDurationMinutes: true,
                issuesCertificate: true,
                certificateSignatoryOverrideId: true,
            },
        });
        if (!course) {
            return {
                ready: false,
                blocking_issues: [{ code: 'course_not_found', message: 'Course not found.' }],
                warnings: [],
                checklist: [],
            };
        }
        if (!course.title?.trim())
            blocking.push({ code: 'title_required', message: 'Course title is required.' });
        if (!course.shortDescription?.trim())
            blocking.push({ code: 'short_description_required', message: 'Short description is required.' });
        if (!course.dripMode)
            blocking.push({ code: 'drip_mode_required', message: 'A drip mode must be set.' });
        if (!course.coverImageStorageKey)
            blocking.push({
                code: 'cover_image_required',
                message: 'A cover image is required.',
                details: { field: 'cover_image_url' },
            });
        if (!course.categoryId)
            blocking.push({
                code: 'category_required',
                message: 'Choose a category for the course.',
                details: { field: 'category_id' },
            });
        const modules = await m.getRepository(course_module_entity_1.CourseModule).find({
            where: { courseId },
            select: { id: true, title: true },
            order: { sortOrder: 'ASC' },
        });
        if (modules.length === 0)
            blocking.push({ code: 'module_required', message: 'Add at least one module.' });
        const lessonCountByModule = await this.countByGroup(m, lesson_entity_1.Lesson, 'l', 'l.moduleId', 'module_id', 'l.courseId = :courseId', { courseId });
        for (const mod of modules) {
            if ((lessonCountByModule.get(mod.id) ?? 0) === 0)
                blocking.push({
                    code: 'module_empty',
                    message: `Module '${mod.title}' has no lessons.`,
                    details: { module_id: mod.id },
                });
        }
        const lessons = await m
            .getRepository(lesson_entity_1.Lesson)
            .find({ where: { courseId }, select: { id: true, contentType: true, title: true, isRequired: true } });
        const lessonIds = lessons.map((l) => l.id);
        const hasRequiredLesson = lessons.some((l) => l.isRequired);
        if (lessons.length > 0 && !hasRequiredLesson)
            blocking.push({ code: 'required_lesson_missing', message: 'At least one lesson must be required, or no learner can complete the course.' });
        let allLessonsComplete = true;
        const lessonsMissingContent = [];
        if (lessonIds.length > 0) {
            const presence = await this.contentPresence(m, lessonIds);
            for (const lesson of lessons) {
                if (lesson.contentType === 'quiz')
                    continue;
                if (!this.lessonContentComplete(lesson, presence)) {
                    allLessonsComplete = false;
                    lessonsMissingContent.push({ id: lesson.id, title: lesson.title });
                    blocking.push({
                        code: 'lesson_incomplete',
                        message: `Lesson '${lesson.title}' is missing its content.`,
                        details: {
                            lesson_id: lesson.id,
                            field: REQUIRED_CONTENT_FIELD[lesson.contentType] ?? 'content',
                        },
                    });
                }
            }
        }
        const liveLessonIds = new Set(lessonIds);
        const courseQuizzes = (await m.getRepository(quiz_entity_1.Quiz).find({ where: { courseId }, select: { id: true, lessonId: true } })).filter((q) => q.lessonId == null || liveLessonIds.has(q.lessonId));
        const lessonQuizzes = courseQuizzes.filter((q) => q.lessonId != null);
        const allQuizIds = courseQuizzes.map((q) => q.id);
        const questionCountByQuiz = allQuizIds.length > 0
            ? await this.countByGroup(m, quiz_question_entity_1.QuizQuestion, 'q', 'q.quizId', 'quiz_id', 'q.quizId IN (:...ids)', {
                ids: allQuizIds,
            })
            : new Map();
        let allQuizzesHaveQuestions = true;
        for (const quiz of lessonQuizzes) {
            if ((questionCountByQuiz.get(quiz.id) ?? 0) === 0) {
                allQuizzesHaveQuestions = false;
                blocking.push({ code: 'quiz_empty', message: 'A quiz has no questions.', details: { quiz_id: quiz.id } });
            }
        }
        let allQuestionsHaveCorrect = true;
        if (allQuizIds.length > 0) {
            const questions = await m
                .getRepository(quiz_question_entity_1.QuizQuestion)
                .find({ where: { quizId: (0, typeorm_1.In)(allQuizIds) }, select: { id: true } });
            const questionIds = questions.map((q) => q.id);
            if (questionIds.length > 0) {
                const correctRows = await m
                    .getRepository(quiz_question_option_entity_1.QuizQuestionOption)
                    .createQueryBuilder('o')
                    .select('DISTINCT o.questionId', 'question_id')
                    .where('o.questionId IN (:...ids)', { ids: questionIds })
                    .andWhere('o.isCorrect = true')
                    .getRawMany();
                const withCorrect = new Set(correctRows.map((r) => r.question_id));
                for (const q of questions) {
                    if (!withCorrect.has(q.id)) {
                        allQuestionsHaveCorrect = false;
                        blocking.push({
                            code: 'quiz_question_no_correct',
                            message: 'A quiz question has no correct option marked.',
                            details: { question_id: q.id },
                        });
                    }
                }
            }
        }
        if (['scheduled', 'scheduled_and_sequential'].includes(course.dripMode) &&
            (!course.scheduleGranularity || !course.scheduleDateMode))
            blocking.push({ code: 'schedule_config_incomplete', message: 'Scheduled drip needs a granularity and a date mode.' });
        const videoStates = await m
            .getRepository(lesson_video_entity_1.LessonVideo)
            .createQueryBuilder('lv')
            .innerJoin(lesson_entity_1.Lesson, 'l', 'l.id = lv.lesson_id')
            .select('lv.processing_status', 'status')
            .addSelect('COUNT(*)', 'n')
            .where('l.course_id = :courseId', { courseId })
            .groupBy('lv.processing_status')
            .getRawMany();
        const countOf = (match) => videoStates.filter((r) => match(r.status)).reduce((sum, r) => sum + Number(r.n), 0);
        const videoCount = countOf(() => true);
        const failedCount = countOf((st) => st === 'failed');
        const processingCount = countOf((st) => st !== 'ready' && st !== 'failed');
        if (failedCount > 0)
            blocking.push({
                code: 'video_failed',
                message: `${failedCount} video${failedCount === 1 ? '' : 's'} failed to process. Open the lesson and replace the video before publishing.`,
                details: { count: failedCount },
            });
        if (processingCount > 0)
            warnings.push({
                code: 'videos_still_processing',
                message: processingCount === 1
                    ? '1 video is still processing. It usually finishes within a few minutes.'
                    : `${processingCount} videos are still processing. They usually finish within a few minutes.`,
                details: { count: processingCount },
            });
        const quotaWarn = await this.quotaWarning(m);
        if (quotaWarn)
            warnings.push(quotaWarn);
        if (course.estimatedDurationMinutes == null)
            warnings.push({ code: 'estimated_duration_missing', message: 'Consider setting an estimated duration.' });
        if (course.issuesCertificate !== false && (await this.certificatesNeedSignatory(m, course.certificateSignatoryOverrideId)))
            warnings.push({
                code: 'certificate_no_signatory',
                message: 'Certificates are on, but no signatory is set. Learners who complete will get their certificate only after a workspace admin sets a default signatory in Settings › Certificates.',
            });
        const g = (label, ok, sub, fixField) => ({
            label,
            status: ok ? 'pass' : 'fail',
            ...(sub ? { sub } : {}),
            ...(!ok && fixField ? { fix_field: fixField } : {}),
        });
        const totalLessons = lessons.length;
        const modulesWithLessons = modules.filter((md) => (lessonCountByModule.get(md.id) ?? 0) > 0).length;
        const checklist = [
            {
                title: 'Course basics',
                gates: [
                    g('Title set', !!course.title?.trim(), course.title?.trim() || undefined, 'title'),
                    g('Short description set', !!course.shortDescription?.trim(), undefined, 'short_description'),
                    g('Cover image added', !!course.coverImageStorageKey, undefined, 'cover_image_url'),
                    g('Category set', !!course.categoryId, undefined, 'category_id'),
                ],
            },
            {
                title: 'Curriculum',
                gates: [
                    g('At least one module', modules.length > 0, modules.length ? `${modules.length} module${modules.length === 1 ? '' : 's'}` : undefined),
                    g('Every module has lessons', modules.length > 0 && modulesWithLessons === modules.length, `${modulesWithLessons}/${modules.length} with lessons`),
                    {
                        ...g('Every lesson has its content', allLessonsComplete, totalLessons ? `${totalLessons} lesson${totalLessons === 1 ? '' : 's'}` : undefined),
                        ...(lessonsMissingContent.length ? { items: lessonsMissingContent } : {}),
                    },
                    ...(totalLessons > 0
                        ? [g('At least one lesson must be required', hasRequiredLesson, hasRequiredLesson ? undefined : 'Open a lesson and switch Required on.')]
                        : []),
                ],
            },
        ];
        if (videoCount > 0)
            checklist[1].gates.push(g('No video failed to process', failedCount === 0, failedCount > 0 ? `${failedCount} failed. Open the lesson and replace the video.` : `${videoCount} video${videoCount === 1 ? '' : 's'}`));
        if (lessonQuizzes.length > 0) {
            checklist.push({
                title: 'Assessments',
                gates: [
                    g('Every quiz has questions', allQuizzesHaveQuestions, `${lessonQuizzes.length} quiz${lessonQuizzes.length === 1 ? '' : 'zes'}`),
                    g('Every question has a correct answer', allQuestionsHaveCorrect),
                ],
            });
        }
        const deliveryGates = [g('Drip mode set', !!course.dripMode)];
        if (['scheduled', 'scheduled_and_sequential'].includes(course.dripMode))
            deliveryGates.push(g('Scheduled drip configured', !!course.scheduleGranularity && !!course.scheduleDateMode));
        checklist.push({ title: 'Delivery & certificate', gates: deliveryGates });
        return { ready: blocking.length === 0, blocking_issues: blocking, warnings, checklist };
    }
    async certificatesNeedSignatory(m, overrideId) {
        const [tenant] = await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = current_schema() LIMIT 1`);
        if (tenant && tenant.certificates_enabled === false)
            return false;
        const [row] = await m.query(`SELECT EXISTS (
         SELECT 1 FROM certificate_signatories s
          WHERE s.archived_at IS NULL
            AND (s.id = $1 OR s.id = (SELECT default_signatory_id FROM certificate_templates LIMIT 1))
       ) AS ok`, [overrideId]);
        return !row?.ok;
    }
    async countByGroup(m, entity, alias, groupProp, rawKey, where, params) {
        const rows = await m
            .getRepository(entity)
            .createQueryBuilder(alias)
            .select(groupProp, rawKey)
            .addSelect('COUNT(*)', 'count')
            .where(where, params)
            .groupBy(groupProp)
            .getRawMany();
        return new Map(rows.map((r) => [r[rawKey], Number(r.count)]));
    }
    async contentPresence(m, lessonIds) {
        const idSet = async (entity) => new Set((await m
            .getRepository(entity)
            .find({ where: { lessonId: (0, typeorm_1.In)(lessonIds) }, select: { lessonId: true } })).map((r) => r.lessonId));
        const [video, pdf, audio, youtube, link] = await Promise.all([
            idSet(lesson_video_entity_1.LessonVideo),
            idSet(lesson_pdf_entity_1.LessonPdf),
            idSet(lesson_audio_entity_1.LessonAudio),
            idSet(lesson_youtube_entity_1.LessonYoutube),
            idSet(lesson_external_link_entity_1.LessonExternalLink),
        ]);
        const texts = await m
            .getRepository(lesson_text_entity_1.LessonText)
            .find({ where: { lessonId: (0, typeorm_1.In)(lessonIds) }, select: { lessonId: true, contentHtml: true } });
        const galleries = await m
            .getRepository(lesson_image_gallery_entity_1.LessonImageGallery)
            .find({ where: { lessonId: (0, typeorm_1.In)(lessonIds) }, select: { lessonId: true, imageCount: true } });
        return {
            video,
            pdf,
            audio,
            youtube,
            link,
            text: new Map(texts.map((t) => [t.lessonId, t.contentHtml])),
            gallery: new Map(galleries.map((g) => [g.lessonId, g.imageCount])),
        };
    }
    lessonContentComplete(l, p) {
        switch (l.contentType) {
            case 'video':
                return p.video.has(l.id);
            case 'pdf':
                return p.pdf.has(l.id);
            case 'audio':
                return p.audio.has(l.id);
            case 'youtube':
                return p.youtube.has(l.id);
            case 'external_link':
                return p.link.has(l.id);
            case 'text': {
                const html = p.text.get(l.id);
                return !!html && html.trim() !== '';
            }
            case 'image_gallery':
                return (p.gallery.get(l.id) ?? 0) > 0;
            default:
                return true;
        }
    }
    async quotaWarning(m) {
        const ctx = (0, async_context_1.getContext)();
        if (!ctx.tenantId)
            return null;
        const [plan] = await m.query(`SELECT storage_gb AS gb FROM public.tenants WHERE id = $1`, [ctx.tenantId]);
        const quota = Number(plan?.gb ?? 0) * 1024 ** 3;
        if (quota <= 0)
            return null;
        const [used] = await m.query(course_storage_1.WORKSPACE_STORAGE_SQL);
        const percent = Math.round((Number(used?.b ?? 0) / quota) * 100);
        if (percent <= 95)
            return null;
        return { code: 'quota_high', message: `Storage is at ${percent}% of your plan's limit.`, details: { percent } };
    }
};
exports.PublishValidatorService = PublishValidatorService;
exports.PublishValidatorService = PublishValidatorService = __decorate([
    (0, common_1.Injectable)()
], PublishValidatorService);
//# sourceMappingURL=publish-validator.service.js.map