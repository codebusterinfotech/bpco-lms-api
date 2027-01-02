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
exports.LessonContentService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const audit_service_1 = require("../../../common/services/audit.service");
const tiptap_sanitizer_service_1 = require("../../../common/services/tiptap-sanitizer.service");
const upload_limits_1 = require("../../../common/upload-limits");
const image_optimise_1 = require("../../../common/image-optimise");
const upload_limits_service_1 = require("../../workspace/upload-limits.service");
const media_url_1 = require("../../../common/media-url");
const content_retention_1 = require("../../../common/content-retention");
const storage_file_cleanup_queue_1 = require("../../../common/storage-file-cleanup-queue");
const lesson_entity_1 = require("../../../entities/tenant/lesson.entity");
const course_entity_1 = require("../../../entities/tenant/course.entity");
const course_module_entity_1 = require("../../../entities/tenant/course-module.entity");
const lesson_text_entity_1 = require("../../../entities/tenant/lesson-text.entity");
const lesson_youtube_entity_1 = require("../../../entities/tenant/lesson-youtube.entity");
const lesson_external_link_entity_1 = require("../../../entities/tenant/lesson-external-link.entity");
const lesson_video_entity_1 = require("../../../entities/tenant/lesson-video.entity");
const lesson_audio_entity_1 = require("../../../entities/tenant/lesson-audio.entity");
const lesson_pdf_entity_1 = require("../../../entities/tenant/lesson-pdf.entity");
const lesson_image_gallery_entity_1 = require("../../../entities/tenant/lesson-image-gallery.entity");
const lesson_gallery_image_entity_1 = require("../../../entities/tenant/lesson-gallery-image.entity");
const lesson_text_image_entity_1 = require("../../../entities/tenant/lesson-text-image.entity");
const text_images_1 = require("../text-images");
const course_storage_1 = require("./course-storage");
const DANGEROUS_SCHEMES = ['javascript:', 'data:', 'file:', 'vbscript:'];
let LessonContentService = class LessonContentService {
    tenantDb;
    audit;
    sanitizer;
    uploadLimits;
    constructor(tenantDb, audit, sanitizer, uploadLimits) {
        this.tenantDb = tenantDb;
        this.audit = audit;
        this.sanitizer = sanitizer;
        this.uploadLimits = uploadLimits;
    }
    async getText(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'text', false);
            const row = await m.getRepository(lesson_text_entity_1.LessonText).findOne({ where: { lessonId } });
            if (!row)
                throw this.contentNotFound();
            const images = await m.getRepository(lesson_text_image_entity_1.LessonTextImage).find({ where: { lessonId } });
            const dto = textDto(row);
            return { ...dto, content_html: (0, text_images_1.withServedImages)(dto.content_html, images.map((i) => i.storageKey)) };
        });
    }
    async textImages(m, lessonId) {
        const images = await m.getRepository(lesson_text_image_entity_1.LessonTextImage).find({ where: { lessonId } });
        const byKey = new Map();
        for (const i of images) {
            const k = (0, text_images_1.textImageKey)(i.storageKey);
            if (k)
                byKey.set(k, i.storageKey);
        }
        const bytes = images.filter((i) => !i.unusedSince).reduce((s, i) => s + Number(i.fileSizeBytes), 0);
        return { byKey, bytes };
    }
    async markTextImageUse(m, lessonId, html) {
        const inText = new Set();
        for (const [, src] of html.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/g)) {
            const k = (0, text_images_1.textImageKey)(src.replace(/&amp;/g, '&'));
            if (k)
                inText.add(k);
        }
        const repo = m.getRepository(lesson_text_image_entity_1.LessonTextImage);
        for (const i of await repo.find({ where: { lessonId } })) {
            const used = inText.has((0, text_images_1.textImageKey)(i.storageKey) ?? '');
            if (used && i.unusedSince)
                await repo.update({ id: i.id }, { unusedSince: null });
            if (!used && !i.unusedSince)
                await repo.update({ id: i.id }, { unusedSince: new Date() });
        }
    }
    async queueReplaced(m, lessonId, oldStored, newStored) {
        if (!oldStored || (0, media_url_1.mediaKeyOf)(oldStored) === (0, media_url_1.mediaKeyOf)(newStored))
            return;
        await (0, storage_file_cleanup_queue_1.queueFileCleanup)(m, [{ stored: oldStored, lessonId, reason: 'replaced', afterDays: content_retention_1.REPLACED_KEEP_DAYS }]);
    }
    async addTextImage(lessonId, file) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'text', true);
            await m.getRepository(lesson_text_image_entity_1.LessonTextImage).save(m.getRepository(lesson_text_image_entity_1.LessonTextImage).create({ lessonId, storageKey: file.url, fileSizeBytes: String(file.sizeBytes) }));
            const text = await m.getRepository(lesson_text_entity_1.LessonText).findOne({ where: { lessonId } });
            const { bytes } = await this.textImages(m, lessonId);
            await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, (0, course_storage_1.textBytes)(text?.contentHtml ?? '') + bytes);
            return { url: (0, media_url_1.servedMediaUrl)(file.url) ?? file.url };
        });
    }
    async updateText(lessonId, dto) {
        const textMax = await this.uploadLimits.bytes('lessonTextHtml');
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'text', true);
            const repo = m.getRepository(lesson_text_entity_1.LessonText);
            const patch = {};
            const images = await this.textImages(m, lessonId);
            if (dto.content_html !== undefined)
                patch.contentHtml = this.sanitizer.sanitize(dto.content_html, textMax, 'content_too_large', (src) => {
                    const k = (0, text_images_1.textImageKey)(src);
                    return k ? images.byKey.get(k) ?? null : null;
                });
            if (Object.keys(patch).length > 0) {
                const existing = await repo.findOne({ where: { lessonId } });
                if (existing) {
                    await repo.update({ lessonId }, patch);
                }
                else {
                    await repo.save(repo.create({
                        lessonId,
                        contentHtml: patch.contentHtml ?? '',
                    }));
                }
                if (patch.contentHtml !== undefined) {
                    await this.markTextImageUse(m, lessonId, patch.contentHtml);
                    const { bytes } = await this.textImages(m, lessonId);
                    await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, (0, course_storage_1.textBytes)(patch.contentHtml) + bytes);
                }
                await this.audit.logWith(m, {
                    action: 'lesson.updated',
                    category: 'lesson',
                    entityType: 'lesson',
                    entityId: lessonId,
                    details: { content_type: 'text' },
                });
            }
            const row = await repo.findOne({ where: { lessonId } });
            const saved = textDto(row);
            return { ...saved, content_html: (0, text_images_1.withServedImages)(saved.content_html, [...images.byKey.values()]) };
        });
    }
    async getYoutube(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'youtube', false);
            const row = await m.getRepository(lesson_youtube_entity_1.LessonYoutube).findOne({ where: { lessonId } });
            return row ? youtubeDto(row) : null;
        });
    }
    async putYoutube(lessonId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'youtube', true);
            const videoId = extractYoutubeId(dto.youtube_url);
            if (!videoId)
                throw new common_1.UnprocessableEntityException({
                    error: { code: 'invalid_youtube_url', message: 'Could not parse a YouTube URL.' },
                });
            if (!/^[A-Za-z0-9_-]{11}$/.test(videoId))
                throw new common_1.UnprocessableEntityException({
                    error: { code: 'invalid_youtube_video_id', message: 'Invalid YouTube video id.' },
                });
            const repo = m.getRepository(lesson_youtube_entity_1.LessonYoutube);
            const existing = await repo.findOne({ where: { lessonId } });
            const fields = {
                youtubeVideoId: videoId,
                youtubeUrl: dto.youtube_url,
                minWatchPercent: dto.min_watch_percent ?? existing?.minWatchPercent ?? 90,
                ...(dto.duration_seconds != null
                    ? { cachedDurationSec: Math.round(dto.duration_seconds), metadataFetchedAt: new Date() }
                    : existing && existing.youtubeVideoId !== videoId
                        ? { cachedDurationSec: null, metadataFetchedAt: null }
                        : {}),
            };
            if (existing)
                await repo.update({ lessonId }, fields);
            else
                await repo.save(repo.create({ lessonId, ...fields }));
            await this.audit.logWith(m, {
                action: 'lesson.content_uploaded',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                details: { content_type: 'youtube', youtube_video_id: videoId },
            });
            const row = await repo.findOne({ where: { lessonId } });
            return youtubeDto(row);
        });
    }
    async getExternalLink(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'external_link', false);
            const row = await m
                .getRepository(lesson_external_link_entity_1.LessonExternalLink)
                .findOne({ where: { lessonId } });
            return row ? externalLinkDto(row) : null;
        });
    }
    async putExternalLink(lessonId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'external_link', true);
            this.assertSafeUrl(dto.external_url);
            const repo = m.getRepository(lesson_external_link_entity_1.LessonExternalLink);
            const fields = {
                externalUrl: dto.external_url,
                buttonLabel: dto.button_label?.trim() || lesson_external_link_entity_1.DEFAULT_LINK_BUTTON_LABEL,
                shortDescription: dto.short_description ?? null,
            };
            const existing = await repo.findOne({ where: { lessonId } });
            if (existing)
                await repo.update({ lessonId }, fields);
            else
                await repo.save(repo.create({ lessonId, ...fields }));
            await this.audit.logWith(m, {
                action: 'lesson.content_uploaded',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                details: { content_type: 'external_link' },
            });
            const row = await repo.findOne({ where: { lessonId } });
            return externalLinkDto(row);
        });
    }
    async getVideo(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'video', false);
            const row = await m.getRepository(lesson_video_entity_1.LessonVideo).findOne({ where: { lessonId } });
            return row ? videoDto(row) : null;
        });
    }
    async assertVideoUploadable(lessonId) {
        await this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'video', true);
        });
    }
    async recordVideoTicket(lessonId, videoId) {
        await this.tenantDb.runInTenant(async (m) => {
            await m.query(`INSERT INTO video_upload_tickets (bunny_video_id, lesson_id) VALUES ($1, $2)`, [videoId, lessonId]);
            await m.query(`INSERT INTO public.bunny_video_lessons (bunny_video_id, schema_name, lesson_id) VALUES ($1, current_schema(), $2)
           ON CONFLICT (bunny_video_id) DO NOTHING`, [videoId, lessonId]);
        });
    }
    async useVideoTicket(m, lessonId, videoId) {
        const [ticket] = typeof videoId === 'string'
            ? await m.query(`SELECT 1 FROM video_upload_tickets WHERE bunny_video_id = $1 AND lesson_id = $2`, [videoId, lessonId])
            : [];
        if (!ticket) {
            throw new common_1.UnprocessableEntityException({
                error: { code: 'video_not_for_lesson', message: 'This video was not uploaded to this lesson. Please upload it again.' },
            });
        }
        await m.query(`UPDATE video_upload_tickets SET used_at = COALESCE(used_at, now()) WHERE bunny_video_id = $1`, [videoId]);
    }
    async setVideoLength(lessonId, seconds) {
        await this.tenantDb.runInTenant(async (m) => {
            await m.getRepository(lesson_video_entity_1.LessonVideo).update({ lessonId }, { durationSeconds: Math.round(seconds) });
        });
    }
    async setVideo(lessonId, file) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'video', true);
            if (file.stream)
                await this.useVideoTicket(m, lessonId, file.stream.videoId);
            const repo = m.getRepository(lesson_video_entity_1.LessonVideo);
            const fields = {
                videoProvider: file.provider ?? 'local',
                videoProviderRef: file.url,
                durationSeconds: null,
                fileSizeBytes: String(file.sizeBytes),
                processingStatus: file.stream ? 'processing' : 'ready',
                processingProgressPct: file.stream ? 0 : 100,
                processingError: null,
                processingSince: file.stream ? new Date() : null,
                statusEventAt: null,
                stuckAlertSentAt: null,
                sizeConfirmedAt: file.stream ? null : new Date(),
                bunnyTotalBytes: null,
            };
            const existing = await repo.findOne({ where: { lessonId } });
            if (existing)
                await this.queueReplaced(m, lessonId, existing.videoProviderRef, file.url);
            if (existing)
                await repo.update({ lessonId }, fields);
            else
                await repo.save(repo.create({ lessonId, ...fields }));
            await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, file.sizeBytes);
            await this.audit.logWith(m, {
                action: 'lesson.content_uploaded',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                details: { content_type: 'video', size_bytes: file.sizeBytes },
            });
            const row = await repo.findOne({ where: { lessonId } });
            return videoDto(row);
        });
    }
    async confirmVideoSize(lessonId, bytes, schema) {
        const work = async (m) => {
            const [row] = await m.query(`SELECT l.module_id, md.course_id FROM lessons l JOIN modules md ON md.id = l.module_id WHERE l.id = $1`, [lessonId]);
            if (!row)
                return;
            await m.getRepository(lesson_video_entity_1.LessonVideo).update({ lessonId }, { fileSizeBytes: String(Math.round(bytes)), sizeConfirmedAt: new Date() });
            await this.recomputeStorage(m, lessonId, row.module_id, row.course_id, bytes);
        };
        if (schema)
            await this.tenantDb.runInSchema(schema, work);
        else
            await this.tenantDb.runInTenant(work);
    }
    async updateVideo(lessonId, minWatchPercent) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'video', true);
            const repo = m.getRepository(lesson_video_entity_1.LessonVideo);
            const row = await repo.findOne({ where: { lessonId } });
            if (!row)
                throw this.contentNotFound();
            const pct = Math.max(1, Math.min(100, Math.round(minWatchPercent)));
            await repo.update({ lessonId }, { minWatchPercent: pct });
            await this.logLesson(m, lessonId, 'lesson.settings_updated', {
                before: { min_watch_percent: row.minWatchPercent },
                after: { min_watch_percent: pct },
            });
            return videoDto((await repo.findOne({ where: { lessonId } })));
        });
    }
    async getAudio(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'audio', false);
            const row = await m.getRepository(lesson_audio_entity_1.LessonAudio).findOne({ where: { lessonId } });
            return row ? audioDto(row) : null;
        });
    }
    async setAudio(lessonId, file) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'audio', true);
            const repo = m.getRepository(lesson_audio_entity_1.LessonAudio);
            const fields = {
                storageKey: file.url,
                fileName: file.fileName,
                fileSizeBytes: String(file.sizeBytes),
                fileFormat: file.format,
                durationSeconds: file.durationSeconds,
            };
            const existing = await repo.findOne({ where: { lessonId } });
            if (existing)
                await this.queueReplaced(m, lessonId, existing.storageKey, file.url);
            if (existing)
                await repo.update({ lessonId }, fields);
            else
                await repo.save(repo.create({ lessonId, ...fields }));
            await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, file.sizeBytes);
            await this.audit.logWith(m, {
                action: 'lesson.content_uploaded',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                details: { content_type: 'audio', size_bytes: file.sizeBytes },
            });
            const row = await repo.findOne({ where: { lessonId } });
            return audioDto(row);
        });
    }
    async updateAudio(lessonId, dto) {
        const posterMax = await this.uploadLimits.bytes('lessonThumbnail');
        (0, upload_limits_1.assertDataUrlWithin)(dto.thumbnailUrl, posterMax, 'The thumbnail');
        const poster = await (0, image_optimise_1.optimiseImageDataUrl)(dto.thumbnailUrl, 'squareThumb');
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'audio', true);
            const repo = m.getRepository(lesson_audio_entity_1.LessonAudio);
            const row = await repo.findOne({ where: { lessonId } });
            if (!row)
                throw this.contentNotFound();
            const patch = {};
            if (dto.minListenPercent !== undefined)
                patch.minListenPercent = Math.max(1, Math.min(100, Math.round(dto.minListenPercent)));
            if (dto.thumbnailUrl !== undefined)
                patch.thumbnailUrl = poster ?? null;
            if (Object.keys(patch).length)
                await repo.update({ lessonId }, patch);
            const now = (await repo.findOne({ where: { lessonId } }));
            await this.logLesson(m, lessonId, 'lesson.settings_updated', {
                before: { min_listen_percent: row.minListenPercent, thumbnail: row.thumbnailUrl ? 'set' : 'none' },
                after: { min_listen_percent: now.minListenPercent, thumbnail: now.thumbnailUrl ? (now.thumbnailUrl === row.thumbnailUrl ? 'set' : 'replaced') : 'none' },
            });
            return audioDto(now);
        });
    }
    async getPdf(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'pdf', false);
            const row = await m.getRepository(lesson_pdf_entity_1.LessonPdf).findOne({ where: { lessonId } });
            return row ? pdfDto(row) : null;
        });
    }
    async setPdf(lessonId, file) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'pdf', true);
            const repo = m.getRepository(lesson_pdf_entity_1.LessonPdf);
            const fields = {
                storageKey: file.url,
                fileName: file.fileName,
                fileSizeBytes: String(file.sizeBytes),
                pageCount: file.pageCount,
            };
            const existing = await repo.findOne({ where: { lessonId } });
            if (existing)
                await this.queueReplaced(m, lessonId, existing.storageKey, file.url);
            const ruleNoLongerFits = existing?.minPagesRead != null && file.pageCount != null && existing.minPagesRead >= file.pageCount;
            if (existing)
                await repo.update({ lessonId }, ruleNoLongerFits ? { ...fields, minPagesRead: null } : fields);
            else
                await repo.save(repo.create({ lessonId, ...fields }));
            if (ruleNoLongerFits) {
                await this.logLesson(m, lessonId, 'lesson.settings_updated', {
                    before: { min_pages_read: existing.minPagesRead },
                    after: { min_pages_read: null },
                });
            }
            await this.recomputeStorage(m, lessonId, lesson.moduleId, lesson.courseId, file.sizeBytes);
            await this.audit.logWith(m, {
                action: 'lesson.content_uploaded',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                details: { content_type: 'pdf', size_bytes: file.sizeBytes },
            });
            const row = await repo.findOne({ where: { lessonId } });
            return pdfDto(row);
        });
    }
    async updatePdf(lessonId, autoCompleteOnLastPage, minPagesRead) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'pdf', true);
            const repo = m.getRepository(lesson_pdf_entity_1.LessonPdf);
            const row = await repo.findOne({ where: { lessonId } });
            if (!row)
                throw this.contentNotFound();
            const patch = { autoCompleteOnLastPage };
            if (minPagesRead !== undefined) {
                const pages = row.pageCount ?? null;
                patch.minPagesRead =
                    minPagesRead === null || (pages != null && minPagesRead >= pages) ? null : Math.max(1, minPagesRead);
            }
            await repo.update({ lessonId }, patch);
            const now = (await repo.findOne({ where: { lessonId } }));
            await this.logLesson(m, lessonId, 'lesson.settings_updated', {
                before: { auto_complete_on_last_page: row.autoCompleteOnLastPage, min_pages_read: row.minPagesRead },
                after: { auto_complete_on_last_page: now.autoCompleteOnLastPage, min_pages_read: now.minPagesRead },
            });
            return pdfDto(now);
        });
    }
    MAX_GALLERY_IMAGES = 50;
    async getGallery(lessonId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'image_gallery', false);
            return this.galleryDto(m, lessonId);
        });
    }
    async addGalleryImages(lessonId, files) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'image_gallery', true);
            const containerRepo = m.getRepository(lesson_image_gallery_entity_1.LessonImageGallery);
            const imageRepo = m.getRepository(lesson_gallery_image_entity_1.LessonGalleryImage);
            if (!(await containerRepo.findOne({ where: { lessonId } })))
                await containerRepo.save(containerRepo.create({ lessonId, imageCount: 0 }));
            const current = await imageRepo.count({ where: { lessonId } });
            if (current + files.length > this.MAX_GALLERY_IMAGES)
                throw new common_1.UnprocessableEntityException({
                    error: {
                        code: 'gallery_limit',
                        message: `A gallery can hold at most ${this.MAX_GALLERY_IMAGES} images.`,
                    },
                });
            let order = current;
            for (const f of files) {
                await imageRepo.save(imageRepo.create({
                    lessonId,
                    storageKey: f.url,
                    fileName: f.fileName,
                    fileSizeBytes: String(f.sizeBytes),
                    sortOrder: order++,
                }));
            }
            await this.syncGalleryCount(m, lessonId);
            await this.recomputeGalleryStorage(m, lessonId, lesson.moduleId, lesson.courseId);
            await this.audit.logWith(m, {
                action: 'lesson.content_uploaded',
                category: 'lesson',
                entityType: 'lesson',
                entityId: lessonId,
                details: { content_type: 'image_gallery', added: files.length },
            });
            return this.galleryDto(m, lessonId);
        });
    }
    async removeGalleryImage(lessonId, imageId) {
        return this.tenantDb.runInTenant(async (m) => {
            const lesson = await this.lessonOfType(m, lessonId, 'image_gallery', true);
            const imageRepo = m.getRepository(lesson_gallery_image_entity_1.LessonGalleryImage);
            const img = await imageRepo.findOne({ where: { id: imageId, lessonId } });
            if (!img)
                throw this.contentNotFound();
            await imageRepo.delete({ id: imageId, lessonId });
            await (0, storage_file_cleanup_queue_1.queueFileCleanup)(m, [{ stored: img.storageKey, lessonId, reason: 'removed', afterDays: content_retention_1.REPLACED_KEEP_DAYS }]);
            const rest = await imageRepo.find({ where: { lessonId }, order: { sortOrder: 'ASC' } });
            let order = 0;
            for (const r of rest)
                await imageRepo.update({ id: r.id }, { sortOrder: order++ });
            await this.syncGalleryCount(m, lessonId);
            await this.recomputeGalleryStorage(m, lessonId, lesson.moduleId, lesson.courseId);
            await this.logLesson(m, lessonId, 'lesson.gallery_image_removed');
            return this.galleryDto(m, lessonId);
        });
    }
    async updateGalleryImage(lessonId, imageId, caption) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'image_gallery', true);
            const imageRepo = m.getRepository(lesson_gallery_image_entity_1.LessonGalleryImage);
            const img = await imageRepo.findOne({ where: { id: imageId, lessonId } });
            if (!img)
                throw this.contentNotFound();
            const clean = caption?.trim() ? caption.trim().slice(0, 500) : null;
            await imageRepo.update({ id: imageId, lessonId }, { caption: clean });
            await this.logLesson(m, lessonId, 'lesson.gallery_caption_changed', { before: { caption: img.caption }, after: { caption: clean } });
            return this.galleryDto(m, lessonId);
        });
    }
    async reorderGallery(lessonId, orderedIds) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'image_gallery', true);
            const imageRepo = m.getRepository(lesson_gallery_image_entity_1.LessonGalleryImage);
            const existing = new Set((await imageRepo.find({ where: { lessonId }, select: { id: true } })).map((r) => r.id));
            let order = 0;
            for (const id of orderedIds) {
                if (existing.has(id))
                    await imageRepo.update({ id, lessonId }, { sortOrder: order++ });
            }
            if (order)
                await this.logLesson(m, lessonId, 'lesson.gallery_reordered');
            return this.galleryDto(m, lessonId);
        });
    }
    async setGalleryMinImages(lessonId, minImagesViewed) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lessonOfType(m, lessonId, 'image_gallery', true);
            const repo = m.getRepository(lesson_image_gallery_entity_1.LessonImageGallery);
            const row = await repo.findOne({ where: { lessonId } });
            if (!row)
                throw this.contentNotFound();
            if (minImagesViewed !== undefined) {
                const count = await m.getRepository(lesson_gallery_image_entity_1.LessonGalleryImage).count({ where: { lessonId } });
                const val = minImagesViewed === null || (count > 0 && minImagesViewed >= count) ? null : Math.max(1, minImagesViewed);
                await repo.update({ lessonId }, { minImagesViewed: val });
                await this.logLesson(m, lessonId, 'lesson.settings_updated', {
                    before: { min_images_viewed: row.minImagesViewed },
                    after: { min_images_viewed: val },
                });
            }
            return this.galleryDto(m, lessonId);
        });
    }
    async logLesson(m, lessonId, action, change) {
        let diff;
        if (change) {
            const { before, after } = change;
            const keys = Object.keys(after).filter((k) => String(before[k] ?? '') !== String(after[k] ?? ''));
            if (!keys.length)
                return;
            diff = {
                before: Object.fromEntries(keys.map((k) => [k, before[k] ?? null])),
                after: Object.fromEntries(keys.map((k) => [k, after[k] ?? null])),
            };
        }
        await this.audit.logWith(m, { action, category: 'lesson', entityType: 'lesson', entityId: lessonId, ...(diff ?? {}) });
    }
    async syncGalleryCount(m, lessonId) {
        const count = await m.getRepository(lesson_gallery_image_entity_1.LessonGalleryImage).count({ where: { lessonId } });
        await m.getRepository(lesson_image_gallery_entity_1.LessonImageGallery).update({ lessonId }, { imageCount: count });
    }
    async recomputeStorage(m, lessonId, moduleId, courseId, lessonBytes) {
        await m
            .getRepository(lesson_entity_1.Lesson)
            .update({ id: lessonId }, { storageBytes: String(Math.max(0, Math.round(lessonBytes))) });
        const modSum = await m
            .getRepository(lesson_entity_1.Lesson)
            .createQueryBuilder('l')
            .select('COALESCE(SUM(l.storage_bytes), 0)', 'sum')
            .where('l.module_id = :mid', { mid: moduleId })
            .getRawOne();
        await m
            .getRepository(course_module_entity_1.CourseModule)
            .update({ id: moduleId }, { storageBytes: String(modSum?.sum ?? '0') });
        await (0, course_storage_1.recomputeCourseStorage)(m, courseId);
    }
    async recomputeGalleryStorage(m, lessonId, moduleId, courseId) {
        const raw = await m
            .getRepository(lesson_gallery_image_entity_1.LessonGalleryImage)
            .createQueryBuilder('g')
            .select('COALESCE(SUM(g.file_size_bytes), 0)', 'sum')
            .where('g.lesson_id = :l', { l: lessonId })
            .getRawOne();
        await this.recomputeStorage(m, lessonId, moduleId, courseId, Number(raw?.sum ?? 0));
    }
    async galleryDto(m, lessonId) {
        const container = await m
            .getRepository(lesson_image_gallery_entity_1.LessonImageGallery)
            .findOne({ where: { lessonId } });
        const images = await m
            .getRepository(lesson_gallery_image_entity_1.LessonGalleryImage)
            .find({ where: { lessonId }, order: { sortOrder: 'ASC' } });
        return {
            lesson_id: lessonId,
            image_count: images.length,
            max_images: this.MAX_GALLERY_IMAGES,
            min_images_viewed: container?.minImagesViewed ?? null,
            images: images.map((r) => ({
                id: r.id,
                image_url: serveUrl(r.storageKey),
                file_name: r.fileName,
                file_size_bytes: Number(r.fileSizeBytes),
                caption: r.caption,
                sort_order: r.sortOrder,
                width: r.width,
                height: r.height,
            })),
        };
    }
    assertSafeUrl(url) {
        const lower = url.trim().toLowerCase();
        if (DANGEROUS_SCHEMES.some((s) => lower.startsWith(s)))
            throw new common_1.UnprocessableEntityException({
                error: { code: 'dangerous_url', message: 'This URL scheme is not allowed.' },
            });
        if (!/^https?:\/\//i.test(url.trim()))
            throw new common_1.UnprocessableEntityException({
                error: { code: 'invalid_url', message: 'URL must be HTTP or HTTPS.' },
            });
    }
    async lessonOfType(m, lessonId, type, forWrite) {
        const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: lessonId } });
        if (!lesson)
            throw new common_1.NotFoundException({
                error: { code: 'lesson_not_found', message: 'Lesson not found.' },
            });
        if (lesson.contentType !== type)
            throw new common_1.ConflictException({
                error: {
                    code: 'lesson_content_type_mismatch',
                    message: `Lesson is of type '${lesson.contentType}', not '${type}'.`,
                },
            });
        if (forWrite) {
            const course = await m
                .getRepository(course_entity_1.Course)
                .findOne({ where: { id: lesson.courseId }, select: { id: true, status: true } });
            if (course?.status === 'archived')
                throw new common_1.GoneException({
                    error: { code: 'course_archived', message: 'Archived courses are read-only.' },
                });
        }
        return lesson;
    }
    contentNotFound() {
        return new common_1.NotFoundException({
            error: { code: 'content_not_set', message: 'No content has been set for this lesson.' },
        });
    }
};
exports.LessonContentService = LessonContentService;
exports.LessonContentService = LessonContentService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService,
        tiptap_sanitizer_service_1.TipTapSanitizerService,
        upload_limits_service_1.UploadLimitsService])
], LessonContentService);
function extractYoutubeId(url) {
    try {
        const u = new URL(url.trim());
        const host = u.hostname.replace(/^www\./, '');
        if (host === 'youtu.be')
            return u.pathname.slice(1).split('/')[0] || null;
        if (host === 'youtube.com' || host === 'm.youtube.com') {
            if (u.searchParams.get('v'))
                return u.searchParams.get('v');
            const parts = u.pathname.split('/').filter(Boolean);
            if (['embed', 'shorts', 'v'].includes(parts[0]))
                return parts[1] ?? null;
        }
        return null;
    }
    catch {
        return null;
    }
}
function serveUrl(stored) {
    return (0, media_url_1.servedMediaUrl)(stored);
}
function pdfDto(r) {
    return {
        lesson_id: r.lessonId,
        pdf_url: serveUrl(r.storageKey),
        file_name: r.fileName,
        file_size_bytes: Number(r.fileSizeBytes),
        page_count: r.pageCount,
        auto_complete_on_last_page: r.autoCompleteOnLastPage,
        min_pages_read: r.minPagesRead,
    };
}
function audioDto(r) {
    return {
        lesson_id: r.lessonId,
        audio_url: serveUrl(r.storageKey),
        file_name: r.fileName,
        file_size_bytes: Number(r.fileSizeBytes),
        file_format: r.fileFormat,
        duration_seconds: r.durationSeconds,
        min_listen_percent: r.minListenPercent,
        thumbnail_url: r.thumbnailUrl,
    };
}
function videoDto(r) {
    return {
        lesson_id: r.lessonId,
        video_provider: r.videoProvider,
        video_url: r.videoProviderRef,
        file_size_bytes: Number(r.fileSizeBytes),
        duration_seconds: r.durationSeconds,
        processing_status: r.processingStatus,
        min_watch_percent: r.minWatchPercent,
        size_confirmed: r.sizeConfirmedAt != null,
    };
}
function textDto(r) {
    return {
        lesson_id: r.lessonId,
        content_html: r.contentHtml,
        created_at: new Date(r.createdAt).toISOString(),
        updated_at: new Date(r.updatedAt).toISOString(),
    };
}
function youtubeDto(r) {
    return {
        lesson_id: r.lessonId,
        youtube_video_id: r.youtubeVideoId,
        youtube_url: r.youtubeUrl,
        cached_title: r.cachedTitle,
        cached_thumbnail: r.cachedThumbnail,
        cached_duration_sec: r.cachedDurationSec,
        metadata_fetched_at: r.metadataFetchedAt
            ? new Date(r.metadataFetchedAt).toISOString()
            : null,
        min_watch_percent: r.minWatchPercent,
        embed_url: `https://www.youtube.com/embed/${r.youtubeVideoId}`,
        created_at: new Date(r.createdAt).toISOString(),
        updated_at: new Date(r.updatedAt).toISOString(),
    };
}
function externalLinkDto(r) {
    return {
        lesson_id: r.lessonId,
        external_url: r.externalUrl,
        button_label: r.buttonLabel,
        short_description: r.shortDescription,
        created_at: new Date(r.createdAt).toISOString(),
        updated_at: new Date(r.updatedAt).toISOString(),
    };
}
//# sourceMappingURL=lesson-content.service.js.map