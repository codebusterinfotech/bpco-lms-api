// src/modules/preview/preview.service.ts
import {
  ConflictException,
  Injectable,
  NotFoundException,
  RequestTimeoutException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { LessonContentService } from '../courses/services/lesson-content.service';
import { QuizService } from '../courses/services/quiz.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { Course } from '../../entities/tenant/course.entity';
import { CourseCategory } from '../../entities/tenant/course-category.entity';

interface AttemptAnswer {
  questionId: string;
  optionIds?: string[];
  text?: string;
}

@Injectable()
export class PreviewService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly content: LessonContentService,
    private readonly quiz: QuizService,
    private readonly stream: BunnyStreamService,
  ) {}

  /** Assert the course exists in this tenant and is not archived (spec §1 errors). */
  async assertPreviewableCourse(courseId: string): Promise<Course> {
    return this.tenantDb.runInTenant(async (m) => {
      const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
      if (!course) {
        throw new NotFoundException({ error: { code: 'not_found', message: 'Course not found.' } });
      }
      if (course.status === 'archived') {
        throw new ConflictException({
          error: { code: 'preview_course_archived', message: 'Preview is disabled on archived courses.' },
        });
      }
      return course;
    });
  }

  /** Full lesson payload for the preview runtime (spec §2). */
  async getLesson(courseId: string, lessonId: string, sub: string) {
    const meta = await this.tenantDb.runInTenant(async (m) => this.buildMeta(m, courseId, lessonId));
    const content = await this.buildContent(meta.lesson, sub);
    const completionRule = this.completionRule(meta.lesson.contentType, content);
    return {
      id: meta.lesson.id,
      courseId,
      moduleId: meta.lesson.moduleId,
      type: meta.lesson.contentType,
      title: meta.lesson.title,
      description: meta.lesson.description,
      position: meta.position,
      isRequired: meta.lesson.isRequired,
      completionRule,
      content,
      navigation: meta.navigation,
      course: meta.course,
    };
  }

  /** Fresh signed media URLs for the current lesson content (spec §5). */
  async refreshMedia(courseId: string, lessonId: string, sub: string) {
    const lesson = await this.tenantDb.runInTenant(async (m) => {
      const l = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId } });
      if (!l) throw this.lessonNotFound();
      return l;
    });
    return this.buildContent(lesson, sub);
  }

  /** Grade a preview quiz attempt — computed, never persisted (spec §3). */
  async gradeQuizAttempt(
    courseId: string,
    lessonId: string,
    body: { answers?: AttemptAnswer[]; startedAt?: string; submittedAt?: string },
    sub: string,
  ) {
    await this.tenantDb.runInTenant(async (m) => {
      const l = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId } });
      if (!l || l.contentType !== 'quiz') throw this.lessonNotFound();
    });
    const quiz = await this.quiz.getOrCreateForLesson(lessonId, sub);

    const started = body.startedAt ? Date.parse(body.startedAt) : NaN;
    const submitted = body.submittedAt ? Date.parse(body.submittedAt) : NaN;
    const timeTakenSeconds =
      isFinite(started) && isFinite(submitted) ? Math.max(0, Math.round((submitted - started) / 1000)) : null;
    if (
      quiz.time_limit_minutes &&
      timeTakenSeconds !== null &&
      timeTakenSeconds > quiz.time_limit_minutes * 60
    ) {
      throw new RequestTimeoutException({
        error: { code: 'time_limit_exceeded', message: 'The quiz time limit was exceeded.' },
      });
    }

    const answers = new Map<string, AttemptAnswer>(
      (body.answers ?? []).map((a) => [a.questionId, a]),
    );
    let pointsEarned = 0;
    let pointsTotal = 0;
    let correctCount = 0;
    const questionResults = quiz.questions.map((q) => {
      pointsTotal += q.points;
      const correctIds = q.options.filter((o) => o.is_correct).map((o) => o.id!);
      const given = new Set(answers.get(q.id)?.optionIds ?? []);
      const correct =
        correctIds.length === given.size && correctIds.every((id) => given.has(id));
      if (correct) {
        pointsEarned += q.points;
        correctCount += 1;
      }
      return {
        questionId: q.id,
        correct,
        pointsEarned: correct ? q.points : 0,
        yourAnswer: [...given],
        correctAnswer: correctIds,
        explanation: q.explanation,
      };
    });

    const scorePct = pointsTotal > 0 ? Math.round((pointsEarned / pointsTotal) * 100) : 0;
    return {
      attemptId: null,
      previewSample: true,
      scorePct,
      passed: scorePct >= quiz.pass_mark_percent,
      pointsEarned,
      pointsTotal,
      correctCount,
      totalQuestions: quiz.questions.length,
      timeTakenSeconds,
      attemptsRemaining: quiz.max_attempts ? Math.max(0, quiz.max_attempts - 1) : null,
      questionResults,
    };
  }

  // ---- helpers --------------------------------------------------------------

  private async buildMeta(m: EntityManager, courseId: string, lessonId: string) {
    const lesson = await m.getRepository(Lesson).findOne({ where: { id: lessonId, courseId } });
    if (!lesson) throw this.lessonNotFound();

    const modules = await m
      .getRepository(CourseModule)
      .find({ where: { courseId }, order: { sortOrder: 'ASC' } });
    const allLessons = await m
      .getRepository(Lesson)
      .find({ where: { courseId }, order: { sortOrder: 'ASC' } });

    // ordered flat list: modules by sort_order, lessons by sort_order within module
    const flat: Lesson[] = [];
    const byModule = new Map<string, Lesson[]>();
    for (const l of allLessons) {
      (byModule.get(l.moduleId) ?? byModule.set(l.moduleId, []).get(l.moduleId)!).push(l);
    }
    for (const mod of modules) flat.push(...(byModule.get(mod.id) ?? []));

    const flatIdx = flat.findIndex((l) => l.id === lessonId);
    const mod = modules.find((x) => x.id === lesson.moduleId);
    const modLessons = byModule.get(lesson.moduleId) ?? [];
    const lessonInModule = modLessons.findIndex((l) => l.id === lessonId);

    const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
    const category = course?.categoryId
      ? await m.getRepository(CourseCategory).findOne({ where: { id: course.categoryId } })
      : null;

    return {
      lesson,
      position: flatIdx + 1,
      navigation: {
        previousLessonId: flatIdx > 0 ? flat[flatIdx - 1].id : null,
        nextLessonId: flatIdx < flat.length - 1 ? flat[flatIdx + 1].id : null,
        moduleTitle: mod?.title ?? '',
        modulePosition: modules.findIndex((x) => x.id === lesson.moduleId) + 1,
        lessonInModulePosition: lessonInModule + 1,
        lessonsInModule: modLessons.length,
      },
      course: {
        title: course?.title ?? '',
        categoryName: category?.name ?? null,
        totalLessons: flat.length,
      },
    };
  }

  /** Map stored content to the runtime `content` shape (spec §2.1 / §3). */
  private async buildContent(lesson: Lesson, sub: string): Promise<Record<string, unknown>> {
    const id = lesson.id;
    switch (lesson.contentType) {
      case 'video': {
        const v = await this.content.getVideo(id);
        if (!v) return {};
        const playbackUrl =
          v.video_provider === 'bunny' && this.stream.configured
            ? this.stream.signedEmbedUrl(this.stream.videoIdFromUrl(v.video_url))
            : v.video_url;
        return {
          videoId: this.stream.videoIdFromUrl(v.video_url || ''),
          playbackUrl,
          posterUrl: null,
          durationSeconds: v.duration_seconds,
          qualityLevels: [],
          fileSizeBytes: v.file_size_bytes,
          captionsUrl: null,
          processingStatus: v.processing_status,
        };
      }
      case 'pdf': {
        const p = await this.content.getPdf(id);
        if (!p) return {};
        return {
          fileUrl: p.pdf_url,
          fileName: p.file_name,
          pageCount: p.page_count,
          fileSizeBytes: p.file_size_bytes,
          estimatedReadMinutes: p.page_count ? Math.max(1, Math.round(p.page_count / 2)) : null,
          downloadAllowed: true,
        };
      }
      case 'audio': {
        const a = await this.content.getAudio(id);
        if (!a) return {};
        return {
          fileUrl: a.audio_url,
          fileName: a.file_name,
          durationSeconds: a.duration_seconds,
          fileSizeBytes: a.file_size_bytes,
          format: a.file_format,
        };
      }
      case 'text': {
        const t = await this.content.getText(id);
        return { html: t?.content_html ?? '', estimatedReadMinutes: null };
      }
      case 'image_gallery': {
        const g = await this.content.getGallery(id);
        return {
          images: (g?.images ?? []).map((im) => ({
            id: im.id,
            url: im.image_url,
            thumbnailUrl: im.image_url,
            caption: im.caption,
            width: im.width ?? null,
            height: im.height ?? null,
            fileSizeBytes: im.file_size_bytes,
          })),
          downloadAllowed: false,
        };
      }
      case 'youtube': {
        const y = await this.content.getYoutube(id);
        if (!y) return {};
        return {
          youtubeVideoId: y.youtube_video_id,
          embedUrl: `https://www.youtube.com/embed/${y.youtube_video_id}?rel=0`,
          estimatedDurationSeconds: y.cached_duration_sec ?? null,
        };
      }
      case 'external_link': {
        const e = await this.content.getExternalLink(id);
        if (!e) return {};
        let displayUrl = e.external_url;
        try {
          displayUrl = new URL(e.external_url).host + new URL(e.external_url).pathname;
        } catch {
          /* keep raw */
        }
        return { url: e.external_url, displayUrl, buttonLabel: e.button_label };
      }
      case 'quiz': {
        const q = await this.quiz.getOrCreateForLesson(id, sub);
        return {
          quizId: q.id,
          questionCount: q.question_count,
          passMarkPct: q.pass_mark_percent,
          attemptLimit: q.max_attempts,
          cooldownMinutes: q.cooldown_hours ? q.cooldown_hours * 60 : 0,
          timeLimitSeconds: q.time_limit_minutes ? q.time_limit_minutes * 60 : null,
          showCorrectAnswers: q.show_correct_answers !== 'never',
          showExplanations: q.show_explanations,
          randomizeQuestionOrder: q.randomise_question_order,
          randomizeOptionOrder: q.randomise_option_order,
          oneQuestionPerScreen: q.questions_per_screen === 'one',
          // delivered without correct-answer/explanation fields (identical to learner view)
          questions: q.questions.map((question) => ({
            id: question.id,
            type: question.question_type,
            position: question.sort_order + 1,
            text: question.question_text,
            points: question.points,
            options: question.options.map((o) => ({ id: o.id, text: o.option_text })),
          })),
        };
      }
      default:
        return {};
    }
  }

  private completionRule(type: string, content: Record<string, unknown>) {
    switch (type) {
      case 'video':
        return { kind: 'watch_threshold', thresholdPct: 90 };
      case 'audio':
        return { kind: 'listen_threshold', thresholdPct: 80 };
      case 'pdf':
        return { kind: 'last_page_reached' };
      case 'text':
        return { kind: 'scroll_to_end' };
      case 'image_gallery':
        return { kind: 'all_viewed' };
      case 'youtube':
        return { kind: 'manual' };
      case 'external_link':
        return { kind: 'link_clicked' };
      case 'quiz':
        return { kind: 'quiz_pass', passMarkPct: (content['passMarkPct'] as number) ?? 70 };
      default:
        return { kind: 'manual' };
    }
  }

  private lessonNotFound() {
    return new NotFoundException({
      error: { code: 'preview_lesson_unpublished', message: 'Lesson not found in this course.' },
    });
  }
}
