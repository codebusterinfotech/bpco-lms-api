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
exports.LessonsService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const audit_service_1 = require("../../../common/services/audit.service");
const keep_updated_at_1 = require("../../../common/keep-updated-at");
const unlock_date_1 = require("../unlock-date");
const enrolment_rollup_service_1 = require("../../enrolments/enrolment-rollup.service");
const course_enrolments_1 = require("./course-enrolments");
const required_lessons_1 = require("./required-lessons");
const lesson_entity_1 = require("../../../entities/tenant/lesson.entity");
const course_module_entity_1 = require("../../../entities/tenant/course-module.entity");
const course_entity_1 = require("../../../entities/tenant/course.entity");
const lesson_text_entity_1 = require("../../../entities/tenant/lesson-text.entity");
const lesson_text_image_entity_1 = require("../../../entities/tenant/lesson-text-image.entity");
const text_images_1 = require("../text-images");
const lesson_youtube_entity_1 = require("../../../entities/tenant/lesson-youtube.entity");
const lesson_external_link_entity_1 = require("../../../entities/tenant/lesson-external-link.entity");
const lesson_video_entity_1 = require("../../../entities/tenant/lesson-video.entity");
const lesson_pdf_entity_1 = require("../../../entities/tenant/lesson-pdf.entity");
const lesson_audio_entity_1 = require("../../../entities/tenant/lesson-audio.entity");
const lesson_image_gallery_entity_1 = require("../../../entities/tenant/lesson-image-gallery.entity");
const quiz_entity_1 = require("../../../entities/tenant/quiz.entity");
const quiz_settings_1 = require("../quiz-settings");
const course_storage_1 = require("./course-storage");
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
let LessonsService = class LessonsService {
    audit;
    tenantDb;
    rollup;
    limits;
    constructor(audit, tenantDb, rollup, limits) {
        this.audit = audit;
        this.tenantDb = tenantDb;
        this.rollup = rollup;
        this.limits = limits;
    }
    async create(moduleId, dto, user) {
        return this.tenantDb.runInTenant(async (m) => {
            const lessonRepo = m.getRepository(lesson_entity_1.Lesson);
            const courseId = await this.moduleCourse(m, moduleId);
            await this.assertCourseMutable(m, courseId);
            const sortOrder = dto.sort_order ?? (await this.nextSortOrder(lessonRepo, moduleId));
            const saved = await lessonRepo.save(lessonRepo.create({
                moduleId,
                courseId,
                contentType: dto.content_type,
                title: dto.title,
                description: dto.description ?? null,
                sortOrder,
                isRequired: dto.is_required ?? true,
                estimatedDurationMinutes: dto.estimated_duration_minutes ?? null,
                unlockOffsetDays: dto.unlock_offset_days ?? null,
                unlockDate: (0, unlock_date_1.checkUnlockDate)(dto.unlock_date) ?? null,
            }));
            if (dto.content_type === 'text') {
                const textRepo = m.getRepository(lesson_text_entity_1.LessonText);
                await textRepo.save(textRepo.create({ lessonId: saved.id, contentHtml: '' }));
            }
            else if (dto.content_type === 'quiz') {
                const quizRepo = m.getRepository(quiz_entity_1.Quiz);
                await quizRepo.save(quizRepo.create({ ...(await (0, quiz_settings_1.newQuizFields)(m)), courseId, lessonId: saved.id, title: dto.title, createdBy: user.sub }));
            }
            await this.recomputeCounts(m, moduleId, courseId);
            if (saved.isRequired)
                await this.recomputeCourseEnrolments(m, courseId);
            await this.audit.logWith(m, {
                action: 'lesson.created',
                category: 'lesson',
                entityType: 'lesson',
                entityId: saved.id,
                entityLabel: dto.title,
                details: { content_type: dto.content_type },
            });
            return this.buildDetail(m, saved.id);
        });
    }
    async get(lessonId) {
        return this.tenantDb.runInTenant((m) => this.buildDetail(m, lessonId));
    }
    async update(lessonId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(lesson_entity_1.Lesson);
            const current = await this.getRow(repo, lessonId);
            await this.assertCourseMutable(m, current.courseId);
            if (dto.is_required === false && current.isRequired)
                await (0, required_lessons_1.assertRequiredLessonLeft)(m, current.courseId, [lessonId]);
            const patch = {};
            if (dto.title !== undefined)
                patch.title = dto.title;
            if (dto.description !== undefined)
                patch.description = dto.description;
            if (dto.is_required !== undefined)
                patch.isRequired = dto.is_required;
            if (dto.estimated_duration_minutes !== undefined)
                patch.estimatedDurationMinutes = dto.estimated_duration_minutes;
            if (dto.complete_on_open !== undefined) {
                if (current.contentType === 'quiz')
                    throw new common_1.UnprocessableEntityException({
                        error: { code: 'quiz_has_no_completion_switch', message: 'A quiz lesson completes when the learner passes it.' },
                    });
                patch.completeOnOpen = dto.complete_on_open;
            }
            if (dto.unlock_offset_days !== undefined)
                patch.unlockOffsetDays = dto.unlock_offset_days;
            if (dto.unlock_date !== undefined)
                patch.unlockDate = (0, unlock_date_1.checkUnlockDate)(dto.unlock_date);
            if (Object.keys(patch).length > 0) {
                await repo.update({ id: lessonId }, patch);
                if (patch.isRequired !== undefined && patch.isRequired !== current.isRequired)
                    await this.recomputeCourseEnrolments(m, current.courseId);
                if (patch.title !== undefined && current.contentType === 'quiz')
                    await m.getRepository(quiz_entity_1.Quiz).update({ lessonId }, { title: patch.title });
                await this.audit.logWith(m, {
                    action: 'lesson.updated',
                    category: 'lesson',
                    entityType: 'lesson',
                    entityId: lessonId,
                    entityLabel: dto.title ?? current.title,
                });
            }
            return this.buildDetail(m, lessonId);
        });
    }
    async remove(lessonId, force = false) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(lesson_entity_1.Lesson);
            const current = await this.getRow(repo, lessonId);
            await this.assertCourseMutable(m, current.courseId);
            await (0, required_lessons_1.assertRequiredLessonLeft)(m, current.courseId, [lessonId]);
            const progress = await m.query(`SELECT COUNT(*)::int c FROM lesson_progress WHERE lesson_id = $1`, [lessonId]);
            const progressCount = progress[0].c;
            let forced = false;
            if (progressCount > 0) {
                const allowed = await this.forceDeleteAllowed(m);
                if (!allowed || !force) {
                    throw new common_1.ConflictException({
                        error: {
                            code: 'lesson_has_learner_progress',
                            message: allowed
                                ? `${progressCount} learner${progressCount === 1 ? ' has' : 's have'} already started or completed this lesson. Deleting it hides it from the course; their progress is kept and the lesson can be restored.`
                                : `This lesson can't be deleted because ${progressCount} learner${progressCount === 1 ? ' has' : 's have'} already started or completed it. Learner progress must be preserved.`,
                            details: { learner_progress_count: progressCount, force_available: allowed },
                        },
                    });
                }
                await m.query(`UPDATE enrolments SET current_lesson_id = NULL WHERE current_lesson_id = $1`, [lessonId]);
                forced = true;
            }
            await repo.softDelete(lessonId);
            await this.recomputeCounts(m, current.moduleId, current.courseId);
            await this.recomputeCourseEnrolments(m, current.courseId);
            await this.audit.logWith(m, {
                action: 'lesson.deleted',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                entityLabel: current.title,
                ...(forced ? { details: { forced: true, erased_progress_rows: progressCount } } : {}),
            });
        });
    }
    async listDeleted(courseId) {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await m
                .getRepository(lesson_entity_1.Lesson)
                .createQueryBuilder('l')
                .withDeleted()
                .leftJoin('lesson_video', 'v', 'v.lesson_id = l.id')
                .select([
                'l.id AS id',
                'l.title AS title',
                'l.module_id AS module_id',
                'l.content_type AS content_type',
                'l.deleted_at AS deleted_at',
                'v.bunny_purged_at AS bunny_purged_at',
            ])
                .where('l.course_id = :courseId', { courseId })
                .andWhere('l.deleted_at IS NOT NULL')
                .orderBy('l.deleted_at', 'DESC')
                .getRawMany();
            return rows.map((r) => ({
                id: r.id,
                title: r.title,
                module_id: r.module_id,
                content_type: r.content_type,
                deleted_at: new Date(r.deleted_at).toISOString(),
                video_purged: !!r.bunny_purged_at,
            }));
        });
    }
    async restore(lessonId) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(lesson_entity_1.Lesson);
            const lesson = await repo.findOne({ where: { id: lessonId }, withDeleted: true });
            if (!lesson) {
                throw new common_1.NotFoundException({
                    error: { code: 'lesson_not_found', message: 'Lesson not found.' },
                });
            }
            if (!lesson.deletedAt)
                return;
            await this.assertCourseMutable(m, lesson.courseId);
            const purged = await m.query(`SELECT bunny_purged_at FROM lesson_video WHERE lesson_id = $1`, [lessonId]);
            if (purged[0]?.bunny_purged_at) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'lesson_video_purged',
                        message: 'This lesson cannot be restored: its video was permanently deleted from storage after the retention period. Re-create the lesson and upload the video again.',
                    },
                });
            }
            if (lesson.filesQueuedAt) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'lesson_files_purged',
                        message: 'This lesson cannot be restored: its files were removed from storage after the retention period. Re-create the lesson and upload its files again.',
                    },
                });
            }
            await (0, course_storage_1.assertRoomToRestore)(m, this.limits, Number(lesson.storageBytes) || 0);
            await repo.restore(lessonId);
            await this.recomputeCounts(m, lesson.moduleId, lesson.courseId);
            await this.recomputeCourseEnrolments(m, lesson.courseId);
            await this.audit.logWith(m, {
                action: 'lesson.restored',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                entityLabel: lesson.title,
            });
        });
    }
    async forceDeleteAllowed(m) {
        const row = await m.query(`SELECT allow_lesson_delete_with_progress v FROM tenant_settings LIMIT 1`);
        return row[0]?.v === true;
    }
    async recomputeCourseEnrolments(m, courseId) {
        await (0, course_enrolments_1.recalcCourseEnrolments)(m, this.rollup, courseId);
    }
    async reorder(moduleId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(lesson_entity_1.Lesson);
            const courseId = await this.moduleCourse(m, moduleId);
            await this.assertCourseMutable(m, courseId);
            const current = await repo.find({ where: { moduleId }, select: { id: true } });
            const currentIds = current.map((r) => r.id).sort();
            const suppliedIds = [...dto.lesson_ids].sort();
            if (currentIds.length !== suppliedIds.length ||
                JSON.stringify(currentIds) !== JSON.stringify(suppliedIds)) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'lesson_set_mismatch',
                        message: 'Supplied lesson set does not match the module.',
                        details: { expected_ids: currentIds, received_ids: suppliedIds },
                    },
                });
            }
            for (let i = 0; i < dto.lesson_ids.length; i++) {
                await repo.update({ id: dto.lesson_ids[i] }, { sortOrder: i, updatedAt: keep_updated_at_1.KEEP_UPDATED_AT });
            }
            await this.audit.logWith(m, {
                action: 'lessons.reordered',
                category: 'module',
                entityType: 'module',
                entityId: moduleId,
            });
            const rows = await repo.find({ where: { moduleId }, order: { sortOrder: 'ASC' } });
            return Promise.all(rows.map((r) => this.buildDetail(m, r.id)));
        });
    }
    async move(lessonId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(lesson_entity_1.Lesson);
            const current = await this.getRow(repo, lessonId);
            await this.assertCourseMutable(m, current.courseId);
            const targetCourseId = await this.moduleCourse(m, dto.target_module_id);
            if (targetCourseId !== current.courseId) {
                throw new common_1.UnprocessableEntityException({
                    error: {
                        code: 'cross_course_move_forbidden',
                        message: 'Lessons can only move within the same course.',
                    },
                });
            }
            const sortOrder = dto.sort_order ?? (await this.nextSortOrder(repo, dto.target_module_id));
            await repo.update({ id: lessonId }, { moduleId: dto.target_module_id, sortOrder });
            await this.recomputeModule(m, current.moduleId);
            await this.recomputeModule(m, dto.target_module_id);
            if (dto.target_module_id !== current.moduleId)
                await this.recomputeCourseEnrolments(m, current.courseId);
            await this.audit.logWith(m, {
                action: 'lesson.moved',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                entityLabel: current.title,
                details: { from_module: current.moduleId, to_module: dto.target_module_id },
            });
            return this.buildDetail(m, lessonId);
        });
    }
    async buildDetail(m, lessonId) {
        const lesson = await this.getRow(m.getRepository(lesson_entity_1.Lesson), lessonId);
        const { content, complete } = await this.loadContent(m, lesson);
        return {
            id: lesson.id,
            module_id: lesson.moduleId,
            course_id: lesson.courseId,
            content_type: lesson.contentType,
            title: lesson.title,
            description: lesson.description,
            sort_order: lesson.sortOrder,
            is_required: lesson.isRequired,
            estimated_duration_minutes: lesson.estimatedDurationMinutes,
            complete_on_open: lesson.completeOnOpen,
            unlock_offset_days: lesson.unlockOffsetDays,
            unlock_date: lesson.unlockDate ?? null,
            storage_bytes: Number(lesson.storageBytes),
            content_complete: complete,
            content,
            created_at: new Date(lesson.createdAt).toISOString(),
            updated_at: new Date(lesson.updatedAt).toISOString(),
        };
    }
    async loadContent(m, lesson) {
        const lessonId = lesson.id;
        switch (lesson.contentType) {
            case 'text': {
                const r = await m.getRepository(lesson_text_entity_1.LessonText).findOne({ where: { lessonId } });
                const images = r ? await m.getRepository(lesson_text_image_entity_1.LessonTextImage).find({ where: { lessonId } }) : [];
                return {
                    content: r
                        ? {
                            lesson_id: r.lessonId,
                            content_html: (0, text_images_1.withServedImages)(r.contentHtml, images.map((i) => i.storageKey)),
                        }
                        : null,
                    complete: !!r && r.contentHtml.trim() !== '',
                };
            }
            case 'youtube': {
                const r = await m.getRepository(lesson_youtube_entity_1.LessonYoutube).findOne({ where: { lessonId } });
                return {
                    content: r
                        ? {
                            lesson_id: r.lessonId,
                            youtube_video_id: r.youtubeVideoId,
                            youtube_url: r.youtubeUrl,
                            min_watch_percent: r.minWatchPercent,
                            embed_url: `https://www.youtube.com/embed/${r.youtubeVideoId}`,
                        }
                        : null,
                    complete: !!r,
                };
            }
            case 'external_link': {
                const r = await m
                    .getRepository(lesson_external_link_entity_1.LessonExternalLink)
                    .findOne({ where: { lessonId } });
                return {
                    content: r
                        ? {
                            lesson_id: r.lessonId,
                            external_url: r.externalUrl,
                            button_label: r.buttonLabel,
                            short_description: r.shortDescription,
                        }
                        : null,
                    complete: !!r,
                };
            }
            case 'quiz': {
                const r = await m
                    .getRepository(quiz_entity_1.Quiz)
                    .findOne({ where: { lessonId }, select: { id: true, questionCount: true } });
                return {
                    content: r ? { quiz_id: r.id, question_count: r.questionCount } : null,
                    complete: !!r && r.questionCount > 0,
                };
            }
            case 'video': {
                const r = await m.getRepository(lesson_video_entity_1.LessonVideo).findOne({ where: { lessonId } });
                return { content: r, complete: !!r };
            }
            case 'pdf': {
                const r = await m.getRepository(lesson_pdf_entity_1.LessonPdf).findOne({ where: { lessonId } });
                return { content: r, complete: !!r };
            }
            case 'audio': {
                const r = await m.getRepository(lesson_audio_entity_1.LessonAudio).findOne({ where: { lessonId } });
                return { content: r, complete: !!r };
            }
            case 'image_gallery': {
                const r = await m
                    .getRepository(lesson_image_gallery_entity_1.LessonImageGallery)
                    .findOne({ where: { lessonId } });
                return { content: r, complete: !!r && r.imageCount > 0 };
            }
            default:
                return { content: null, complete: false };
        }
    }
    async nextSortOrder(repo, moduleId) {
        const raw = await repo
            .createQueryBuilder('l')
            .select('COALESCE(MAX(l.sort_order), -1) + 1', 'next')
            .where('l.module_id = :moduleId', { moduleId })
            .getRawOne();
        return Number(raw?.next ?? 0);
    }
    async getRow(repo, lessonId) {
        const row = await repo.findOne({ where: { id: lessonId } });
        if (!row)
            throw new common_1.NotFoundException({
                error: { code: 'lesson_not_found', message: 'Lesson not found.' },
            });
        return row;
    }
    async moduleCourse(m, moduleId) {
        const mod = await m
            .getRepository(course_module_entity_1.CourseModule)
            .findOne({ where: { id: moduleId }, select: { id: true, courseId: true } });
        if (!mod)
            throw new common_1.NotFoundException({
                error: { code: 'module_not_found', message: 'Module not found.' },
            });
        return mod.courseId;
    }
    async assertCourseMutable(m, courseId) {
        const course = await m
            .getRepository(course_entity_1.Course)
            .findOne({ where: { id: courseId }, select: { id: true, status: true } });
        if (!course)
            throw new common_1.NotFoundException({
                error: { code: 'course_not_found', message: 'Course not found.' },
            });
        if (course.status === 'archived')
            throw new common_1.GoneException({
                error: { code: 'course_archived', message: 'Archived courses are read-only.' },
            });
    }
    async recomputeCounts(m, moduleId, courseId) {
        await this.recomputeModule(m, moduleId);
        const lessonCount = await m.getRepository(lesson_entity_1.Lesson).count({ where: { courseId } });
        await m.getRepository(course_entity_1.Course).update({ id: courseId }, { lessonCount });
        await (0, course_storage_1.recomputeCourseStorage)(m, courseId);
    }
    async recomputeModule(m, moduleId) {
        const lessonRepo = m.getRepository(lesson_entity_1.Lesson);
        const lessonCount = await lessonRepo.count({ where: { moduleId } });
        const storage = await lessonRepo
            .createQueryBuilder('l')
            .select('COALESCE(SUM(l.storage_bytes), 0)', 'sum')
            .where('l.module_id = :moduleId', { moduleId })
            .getRawOne();
        await m
            .getRepository(course_module_entity_1.CourseModule)
            .update({ id: moduleId }, { lessonCount, storageBytes: storage?.sum ?? '0' });
    }
};
exports.LessonsService = LessonsService;
exports.LessonsService = LessonsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [audit_service_1.AuditService,
        tenant_data_source_factory_1.TenantDataSourceService,
        enrolment_rollup_service_1.EnrolmentRollupService,
        workspace_limits_service_1.WorkspaceLimitsService])
], LessonsService);
//# sourceMappingURL=lessons.service.js.map