// src/modules/courses/courses/publish-validator.service.ts
import { Injectable } from '@nestjs/common';
import {
  EntityManager,
  EntityTarget,
  In,
  IsNull,
  Not,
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

export interface ValidationIssue {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface PublishReadiness {
  ready: boolean;
  blocking_issues: ValidationIssue[];
  warnings: ValidationIssue[];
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

/**
 * Server-side publish gate (scope §10). `validate` runs every reachable gate
 * without mutating; the courses service flips status only when blocking_issues
 * is empty.
 *
 * NOTE: gate #12 (completion_rule='quiz_pass') and soft warning W3
 * (learning_objectives missing) are skipped — neither column exists in the
 * current schema. The W2 quota check probes information_schema first (the one
 * unavoidable raw query) since tenants.storage_quota_bytes is not yet a column.
 */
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
        dripMode: true,
        scheduleGranularity: true,
        scheduleDateMode: true,
        certificateTrigger: true,
        certificateQuizId: true,
        estimatedDurationMinutes: true,
      },
    });
    if (!course) {
      return {
        ready: false,
        blocking_issues: [{ code: 'course_not_found', message: 'Course not found.' }],
        warnings: [],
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
    if (!course.fullDescription?.trim())
      blocking.push({ code: 'description_required', message: 'A full description is required.' });

    // Gate 6/7: modules exist and each has >=1 lesson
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

    // Gate 8: every (non-quiz) lesson has its required content
    const lessons = await m
      .getRepository(Lesson)
      .find({ where: { courseId }, select: { id: true, contentType: true, title: true } });
    const lessonIds = lessons.map((l) => l.id);
    if (lessonIds.length > 0) {
      const presence = await this.contentPresence(m, lessonIds);
      for (const lesson of lessons) {
        if (lesson.contentType === 'quiz') continue; // gates 9/10
        if (!this.lessonContentComplete(lesson, presence)) {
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

    // Gate 9: every lesson-linked quiz has >=1 question
    const lessonQuizzes = await m
      .getRepository(Quiz)
      .find({ where: { courseId, lessonId: Not(IsNull()) }, select: { id: true } });
    const courseQuizzes = await m
      .getRepository(Quiz)
      .find({ where: { courseId }, select: { id: true } });
    const allQuizIds = courseQuizzes.map((q) => q.id);
    const questionCountByQuiz =
      allQuizIds.length > 0
        ? await this.countByGroup(m, QuizQuestion, 'q', 'q.quizId', 'quiz_id', 'q.quizId IN (:...ids)', {
            ids: allQuizIds,
          })
        : new Map<string, number>();
    for (const quiz of lessonQuizzes) {
      if ((questionCountByQuiz.get(quiz.id) ?? 0) === 0)
        blocking.push({ code: 'quiz_empty', message: 'A quiz has no questions.', details: { quiz_id: quiz.id } });
    }

    // Gate 10: every question (in this course's quizzes) has >=1 correct option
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
          if (!withCorrect.has(q.id))
            blocking.push({
              code: 'quiz_question_no_correct',
              message: 'A quiz question has no correct option marked.',
              details: { question_id: q.id },
            });
        }
      }
    }

    // Gate 11: certificate trigger includes quiz_pass => certificate_quiz_id set
    if (['on_quiz_pass', 'both'].includes(course.certificateTrigger) && !course.certificateQuizId)
      blocking.push({ code: 'certificate_quiz_required', message: 'Select the quiz that grants the certificate.' });

    // Gate 13: scheduled drip => granularity + date_mode set
    if (
      ['scheduled', 'scheduled_and_sequential'].includes(course.dripMode) &&
      (!course.scheduleGranularity || !course.scheduleDateMode)
    )
      blocking.push({ code: 'schedule_config_incomplete', message: 'Scheduled drip needs a granularity and a date mode.' });

    // Soft W1: videos still processing
    const processingCount = await m
      .getRepository(LessonVideo)
      .createQueryBuilder('lv')
      .innerJoin(Lesson, 'l', 'l.id = lv.lesson_id')
      .where('l.course_id = :courseId', { courseId })
      .andWhere("lv.processing_status <> 'ready'")
      .getCount();
    if (processingCount > 0)
      warnings.push({
        code: 'videos_still_processing',
        message: `${processingCount} video(s) are still processing.`,
        details: { count: processingCount },
      });

    // Soft W2: tenant storage > 95% quota
    const quotaWarn = await this.quotaWarning(m);
    if (quotaWarn) warnings.push(quotaWarn);

    // Soft W4: estimated_duration missing
    if (course.estimatedDurationMinutes == null)
      warnings.push({ code: 'estimated_duration_missing', message: 'Consider setting an estimated duration.' });

    return { ready: blocking.length === 0, blocking_issues: blocking, warnings };
  }

  // ---- helpers --------------------------------------------------------------

  /** Generic "COUNT(*) grouped by <groupProp>" → Map(groupValue → count). */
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

  /** Which lessonIds have each content sub-row (+ text/gallery completeness data). */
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

  private async quotaWarning(m: EntityManager): Promise<ValidationIssue | null> {
    const ctx = getContext();
    if (!ctx.tenantId) return null;
    // tenants.storage_quota_bytes is not in the current schema. Probe
    // information_schema first (a system catalog, no entity possible) so a
    // missing column is a no-op rather than a query error that would poison the
    // publish transaction. Lights up automatically once the column is added.
    const hasCol: Array<{ ok: boolean }> = await m.query(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tenants'
           AND column_name = 'storage_quota_bytes'
       ) AS ok`,
    );
    if (!hasCol[0]?.ok) return null;
    const used = await m
      .getRepository(Course)
      .createQueryBuilder('c')
      .select('COALESCE(SUM(c.storage_bytes), 0)', 'sum')
      .getRawOne<{ sum: string }>();
    const tenant: Array<{ quota: string | null }> = await m.query(
      `SELECT storage_quota_bytes AS quota FROM public.tenants WHERE id = $1`,
      [ctx.tenantId],
    );
    const quota = tenant[0]?.quota == null ? 0 : Number(tenant[0].quota);
    if (quota <= 0) return null;
    const percent = Math.round((Number(used?.sum ?? 0) / quota) * 100);
    if (percent <= 95) return null;
    return { code: 'quota_high', message: `Storage is at ${percent}% of quota.`, details: { percent } };
  }
}
