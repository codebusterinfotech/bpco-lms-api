import { Injectable } from '@nestjs/common';
import {
  EntityManager,
  EntityTarget,
  In,
  ObjectLiteral,
} from 'typeorm';
import { getContext } from '../../../common/context/async-context';
import { Course } from '../../../entities/tenant/course.entity';
import { CourseModule } from '../../../entities/tenant/course-module.entity';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import { LessonText } from '../../../entities/tenant/lesson-text.entity';
import { LessonVideo } from '../../../entities/tenant/lesson-video.entity';
import { LessonPdf } from '../../../entities/tenant/lesson-pdf.entity';
import { LessonAudio } from '../../../entities/tenant/lesson-audio.entity';
import { LessonImageGallery } from '../../../entities/tenant/lesson-image-gallery.entity';
import { LessonYoutube } from '../../../entities/tenant/lesson-youtube.entity';
import { LessonExternalLink } from '../../../entities/tenant/lesson-external-link.entity';
import { Quiz } from '../../../entities/tenant/quiz.entity';
import { QuizQuestion } from '../../../entities/tenant/quiz-question.entity';
import { QuizQuestionOption } from '../../../entities/tenant/quiz-question-option.entity';
import { WORKSPACE_STORAGE_SQL } from './course-storage';

export interface ValidationIssue {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ChecklistGate {
  label: string;
  status: 'pass' | 'fail';
  sub?: string;
  fix_field?: string;
  /** OP187: on a failing row, the lessons it is about (the drawer lists and links them). */
  items?: { id: string; title: string }[];
}

export interface ChecklistSection {
  title: string;
  gates: ChecklistGate[];
}

export interface PublishReadiness {
  ready: boolean;
  blocking_issues: ValidationIssue[];
  warnings: ValidationIssue[];
  checklist: ChecklistSection[];
}

const REQUIRED_CONTENT_FIELD: Record<string, string> = {
  video: 'video',
  pdf: 'pdf',
  audio: 'audio',
  text: 'content_html',
  image_gallery: 'images',
  youtube: 'youtube_video_id',
  external_link: 'external_url',
};

interface ContentPresence {
  video: Set<string>;
  pdf: Set<string>;
  audio: Set<string>;
  youtube: Set<string>;
  link: Set<string>;
  text: Map<string, string>;
  gallery: Map<string, number>;
}

@Injectable()
export class PublishValidatorService {
  async validate(m: EntityManager, courseId: string): Promise<PublishReadiness> {
    const blocking: ValidationIssue[] = [];
    const warnings: ValidationIssue[] = [];

    const course = await m.getRepository(Course).findOne({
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

    // Gate 1-5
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
    // LF82 (user 2026-11-22): category is mandatory, so the red "Category set" row is also counted.
    // Covers courses saved before the rule (create and save now refuse a missing category).
    if (!course.categoryId)
      blocking.push({
        code: 'category_required',
        message: 'Choose a category for the course.',
        details: { field: 'category_id' },
      });
    // LF25 (user 2026-11-07): the full description is optional; the learner page hides it when empty.

    const modules = await m.getRepository(CourseModule).find({
      where: { courseId },
      select: { id: true, title: true },
      order: { sortOrder: 'ASC' },
    });
    if (modules.length === 0)
      blocking.push({ code: 'module_required', message: 'Add at least one module.' });

    const lessonCountByModule = await this.countByGroup(
      m,
      Lesson,
      'l',
      'l.moduleId',
      'module_id',
      'l.courseId = :courseId',
      { courseId },
    );
    for (const mod of modules) {
      if ((lessonCountByModule.get(mod.id) ?? 0) === 0)
        blocking.push({
          code: 'module_empty',
          message: `Module '${mod.title}' has no lessons.`,
          details: { module_id: mod.id },
        });
    }

    const lessons = await m
      .getRepository(Lesson)
      .find({ where: { courseId }, select: { id: true, contentType: true, title: true, isRequired: true } });
    const lessonIds = lessons.map((l) => l.id);
    // OP176 (DEC-218 Q11): completion needs at least one required lesson, else no learner can ever complete.
    const hasRequiredLesson = lessons.some((l) => l.isRequired);
    if (lessons.length > 0 && !hasRequiredLesson)
      blocking.push({ code: 'required_lesson_missing', message: 'At least one lesson must be required, or no learner can complete the course.' });
    let allLessonsComplete = true;
    const lessonsMissingContent: { id: string; title: string }[] = []; // OP187
    if (lessonIds.length > 0) {
      const presence = await this.contentPresence(m, lessonIds);
      for (const lesson of lessons) {
        if (lesson.contentType === 'quiz') continue; // gates 9/10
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

    // OP220: a deleted lesson's quiz stays in the quizzes table; only quizzes of live lessons (and a
    // course-level quiz, no lesson) count. `lessons` above already leaves deleted lessons out.
    const liveLessonIds = new Set(lessonIds);
    const courseQuizzes = (
      await m.getRepository(Quiz).find({ where: { courseId }, select: { id: true, lessonId: true } })
    ).filter((q) => q.lessonId == null || liveLessonIds.has(q.lessonId));
    const lessonQuizzes = courseQuizzes.filter((q) => q.lessonId != null);
    const allQuizIds = courseQuizzes.map((q) => q.id);
    const questionCountByQuiz =
      allQuizIds.length > 0
        ? await this.countByGroup(m, QuizQuestion, 'q', 'q.quizId', 'quiz_id', 'q.quizId IN (:...ids)', {
            ids: allQuizIds,
          })
        : new Map<string, number>();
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
        .getRepository(QuizQuestion)
        .find({ where: { quizId: In(allQuizIds) }, select: { id: true } });
      const questionIds = questions.map((q) => q.id);
      if (questionIds.length > 0) {
        const correctRows = await m
          .getRepository(QuizQuestionOption)
          .createQueryBuilder('o')
          .select('DISTINCT o.questionId', 'question_id')
          .where('o.questionId IN (:...ids)', { ids: questionIds })
          .andWhere('o.isCorrect = true')
          .getRawMany<{ question_id: string }>();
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

    if (
      ['scheduled', 'scheduled_and_sequential'].includes(course.dripMode) &&
      (!course.scheduleGranularity || !course.scheduleDateMode)
    )
      blocking.push({ code: 'schedule_config_incomplete', message: 'Scheduled drip needs a granularity and a date mode.' });

    // LF71 (DEC-161, user choice 1a): a video Bunny could not process blocks publishing;
    // one still encoding only warns, because it usually finishes within minutes.
    const videoStates = await m
      .getRepository(LessonVideo)
      .createQueryBuilder('lv')
      .innerJoin(Lesson, 'l', 'l.id = lv.lesson_id')
      .select('lv.processing_status', 'status')
      .addSelect('COUNT(*)', 'n')
      .where('l.course_id = :courseId', { courseId })
      .groupBy('lv.processing_status')
      .getRawMany<{ status: string; n: string }>();
    const countOf = (match: (status: string) => boolean) =>
      videoStates.filter((r) => match(r.status)).reduce((sum, r) => sum + Number(r.n), 0);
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
        message:
          processingCount === 1
            ? '1 video is still processing. It usually finishes within a few minutes.'
            : `${processingCount} videos are still processing. They usually finish within a few minutes.`,
        details: { count: processingCount },
      });

    const quotaWarn = await this.quotaWarning(m);
    if (quotaWarn) warnings.push(quotaWarn);

    if (course.estimatedDurationMinutes == null)
      warnings.push({ code: 'estimated_duration_missing', message: 'Consider setting an estimated duration.' });
    // OP187 (wording agreed 2026-12-05): certificates on but nobody to sign them. The issuer would park
    // every certificate as waiting (certificate-issuer resolveSignatory: active override, else the
    // active workspace default), so say so before publishing. Does not block.
    if (course.issuesCertificate !== false && (await this.certificatesNeedSignatory(m, course.certificateSignatoryOverrideId)))
      warnings.push({
        code: 'certificate_no_signatory',
        message:
          'Certificates are on, but no signatory is set. Learners who complete will get their certificate only after a workspace admin sets a default signatory in Settings › Certificates.',
      });

    // ---- structured checklist (drives the publish drawer UI) ----
    const g = (label: string, ok: boolean, sub?: string, fixField?: string): ChecklistGate => ({
      label,
      status: ok ? 'pass' : 'fail',
      ...(sub ? { sub } : {}),
      ...(!ok && fixField ? { fix_field: fixField } : {}),
    });

    const totalLessons = lessons.length;
    const modulesWithLessons = modules.filter((md) => (lessonCountByModule.get(md.id) ?? 0) > 0).length;
    const checklist: ChecklistSection[] = [
      {
        title: 'Course basics',
        gates: [
          g('Title set', !!course.title?.trim(), course.title?.trim() || undefined, 'title'),
          g('Short description set', !!course.shortDescription?.trim(), undefined, 'short_description'),
          g('Cover image added', !!course.coverImageStorageKey, undefined, 'cover_image_url'),
          g('Category set', !!course.categoryId, undefined, 'category_id'),
          // OP187: no "Owner assigned" row: a course always has an owner, so it could never fail.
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
          // OP176: shown once the course has lessons (with none, the module rows above already fail).
          ...(totalLessons > 0
            ? [g('At least one lesson must be required', hasRequiredLesson, hasRequiredLesson ? undefined : 'Open a lesson and switch Required on.')]
            : []),
        ],
      },
    ];
    // LF71: shown only for courses with videos, so the drawer says why publishing is blocked.
    if (videoCount > 0)
      checklist[1].gates.push(
        g(
          'No video failed to process',
          failedCount === 0,
          failedCount > 0 ? `${failedCount} failed. Open the lesson and replace the video.` : `${videoCount} video${videoCount === 1 ? '' : 's'}`,
        ),
      );

    if (lessonQuizzes.length > 0) {
      checklist.push({
        title: 'Assessments',
        gates: [
          g('Every quiz has questions', allQuizzesHaveQuestions, `${lessonQuizzes.length} quiz${lessonQuizzes.length === 1 ? '' : 'zes'}`),
          g('Every question has a correct answer', allQuestionsHaveCorrect),
        ],
      });
    }

    const deliveryGates: ChecklistGate[] = [g('Drip mode set', !!course.dripMode)];
    if (['scheduled', 'scheduled_and_sequential'].includes(course.dripMode))
      deliveryGates.push(
        g('Scheduled drip configured', !!course.scheduleGranularity && !!course.scheduleDateMode),
      );
    checklist.push({ title: 'Delivery & certificate', gates: deliveryGates });

    return { ready: blocking.length === 0, blocking_issues: blocking, warnings, checklist };
  }

  /**
   * OP187: true when certificates are switched on for the workspace but no active signatory would
   * sign them: neither the course's own (active) nor the template's active default.
   */
  private async certificatesNeedSignatory(m: EntityManager, overrideId: string | null): Promise<boolean> {
    const [tenant] = await m.query(`SELECT certificates_enabled FROM public.tenants WHERE schema_name = current_schema() LIMIT 1`);
    if (tenant && tenant.certificates_enabled === false) return false;
    const [row] = await m.query(
      `SELECT EXISTS (
         SELECT 1 FROM certificate_signatories s
          WHERE s.archived_at IS NULL
            AND (s.id = $1 OR s.id = (SELECT default_signatory_id FROM certificate_templates LIMIT 1))
       ) AS ok`,
      [overrideId],
    );
    return !row?.ok;
  }

  private async countByGroup<T extends ObjectLiteral>(
    m: EntityManager,
    entity: EntityTarget<T>,
    alias: string,
    groupProp: string,
    rawKey: string,
    where: string,
    params: Record<string, unknown>,
  ): Promise<Map<string, number>> {
    const rows = await m
      .getRepository(entity)
      .createQueryBuilder(alias)
      .select(groupProp, rawKey)
      .addSelect('COUNT(*)', 'count')
      .where(where, params)
      .groupBy(groupProp)
      .getRawMany<Record<string, string>>();
    return new Map(rows.map((r) => [r[rawKey], Number(r.count)]));
  }

  private async contentPresence(
    m: EntityManager,
    lessonIds: string[],
  ): Promise<ContentPresence> {
    const idSet = async (entity: EntityTarget<{ lessonId: string }>) =>
      new Set(
        (
          await m
            .getRepository(entity)
            .find({ where: { lessonId: In(lessonIds) }, select: { lessonId: true } })
        ).map((r) => r.lessonId),
      );

    const [video, pdf, audio, youtube, link] = await Promise.all([
      idSet(LessonVideo),
      idSet(LessonPdf),
      idSet(LessonAudio),
      idSet(LessonYoutube),
      idSet(LessonExternalLink),
    ]);
    const texts = await m
      .getRepository(LessonText)
      .find({ where: { lessonId: In(lessonIds) }, select: { lessonId: true, contentHtml: true } });
    const galleries = await m
      .getRepository(LessonImageGallery)
      .find({ where: { lessonId: In(lessonIds) }, select: { lessonId: true, imageCount: true } });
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

  private lessonContentComplete(
    l: Pick<Lesson, 'id' | 'contentType'>,
    p: ContentPresence,
  ): boolean {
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

  /** LF22: warn when workspace storage is over 95% of the plan limit (public.tenants.storage_gb; empty = no limit). */
  private async quotaWarning(m: EntityManager): Promise<ValidationIssue | null> {
    const ctx = getContext();
    if (!ctx.tenantId) return null;
    const [plan]: Array<{ gb: number | null }> = await m.query(
      `SELECT storage_gb AS gb FROM public.tenants WHERE id = $1`,
      [ctx.tenantId],
    );
    const quota = Number(plan?.gb ?? 0) * 1024 ** 3;
    if (quota <= 0) return null;
    const [used] = await m.query(WORKSPACE_STORAGE_SQL); // LF22: same count as uploads and the builder
    const percent = Math.round((Number(used?.b ?? 0) / quota) * 100);
    if (percent <= 95) return null;
    return { code: 'quota_high', message: `Storage is at ${percent}% of your plan's limit.`, details: { percent } };
  }

}
