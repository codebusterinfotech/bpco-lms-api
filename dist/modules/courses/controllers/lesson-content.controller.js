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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var LessonContentController_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonContentController = void 0;
const async_context_1 = require("../../../common/context/async-context");
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
const common_1 = require("@nestjs/common");
const common_2 = require("@nestjs/common");
const path_1 = require("path");
const fs_1 = require("fs");
const crypto_1 = require("crypto");
const pdf_parse_1 = require("pdf-parse");
const upload_limits_1 = require("../../../common/upload-limits");
const limited_upload_interceptor_1 = require("../../../common/interceptors/limited-upload.interceptor");
const upload_limits_service_1 = require("../../workspace/upload-limits.service");
const bunny_storage_service_1 = require("../../../common/services/bunny-storage.service");
const bunny_stream_service_1 = require("../../../common/services/bunny-stream.service");
const audio_length_1 = require("../audio-length");
const media_file_type_1 = require("../../../common/media-file-type");
const image_optimise_1 = require("../../../common/image-optimise");
const common_3 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const course_access_guard_1 = require("../../../common/guards/course-access.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const course_access_decorator_1 = require("../../../common/decorators/course-access.decorator");
const lesson_content_service_1 = require("../services/lesson-content.service");
const video_status_service_1 = require("../services/video-status.service");
const lesson_content_dto_1 = require("../dto/lesson-content.dto");
const UPLOAD_ROOT = (0, path_1.join)(process.cwd(), 'uploads');
const TEXT_IMAGE_TYPES_MESSAGE = 'Only image files (JPG, PNG, WebP, GIF) can be added to a text lesson.';
const GALLERY_TYPES_MESSAGE = 'Only image files (JPG, PNG, WebP, GIF) can be uploaded to a gallery.';
const VIDEO_TYPE_MESSAGE = 'Only video files can be uploaded to a video lesson.';
let MultipartVideoGuard = class MultipartVideoGuard {
    stream;
    constructor(stream) {
        this.stream = stream;
    }
    canActivate() {
        if (!this.stream.configured)
            return true;
        throw new common_3.UnprocessableEntityException({
            error: { code: 'use_direct_upload', message: 'Videos are uploaded straight to our video service. Please reload the page and try again.' },
        });
    }
};
MultipartVideoGuard = __decorate([
    (0, common_2.Injectable)(),
    __metadata("design:paramtypes", [bunny_stream_service_1.BunnyStreamService])
], MultipartVideoGuard);
function realExtension(file, kind, message) {
    const ext = (0, media_file_type_1.mediaExtension)(file.buffer, kind);
    if (!ext)
        throw new common_1.BadRequestException({ error: { code: 'unsupported_file_type', message } });
    return ext;
}
function countPdfPagesHeuristic(buf) {
    try {
        const data = buf.toString('latin1');
        const pageObjs = data.match(/\/Type\s*\/Page\b/g);
        if (pageObjs && pageObjs.length > 0)
            return pageObjs.length;
        const counts = [...data.matchAll(/\/Count\s+(\d+)/g)].map((mm) => parseInt(mm[1], 10));
        if (counts.length)
            return Math.max(...counts);
        return null;
    }
    catch {
        return null;
    }
}
async function pdfPageCount(buf) {
    try {
        const parser = new pdf_parse_1.PDFParse({ data: new Uint8Array(buf) });
        try {
            const info = await parser.getInfo();
            if (info?.total && info.total > 0)
                return info.total;
        }
        finally {
            await parser.destroy();
        }
    }
    catch {
    }
    return countPdfPagesHeuristic(buf);
}
function audioFormat(originalname, mimetype) {
    const ext = (0, path_1.extname)(originalname).toLowerCase();
    if (ext === '.mp3' || mimetype === 'audio/mpeg')
        return 'mp3';
    if (ext === '.m4a' || /audio\/(mp4|x-m4a|aac)/.test(mimetype))
        return 'm4a';
    return null;
}
let LessonContentController = LessonContentController_1 = class LessonContentController {
    svc;
    bunny;
    stream;
    limits;
    videoStatus;
    uploadLimits;
    logger = new common_3.Logger(LessonContentController_1.name);
    constructor(svc, bunny, stream, limits, videoStatus, uploadLimits) {
        this.svc = svc;
        this.bunny = bunny;
        this.stream = stream;
        this.limits = limits;
        this.videoStatus = videoStatus;
        this.uploadLimits = uploadLimits;
    }
    async assertVideoFits(sizeBytes, contentType) {
        const size = Number(sizeBytes);
        if (!Number.isFinite(size) || size <= 0) {
            throw new common_1.BadRequestException({
                error: { code: 'size_required', message: "The video's size is missing. Please choose the file again." },
            });
        }
        if (contentType !== undefined && !(typeof contentType === 'string' && /^video\//.test(contentType))) {
            throw new common_1.BadRequestException({ error: { code: 'unsupported_file_type', message: VIDEO_TYPE_MESSAGE } });
        }
        const max = await this.uploadLimits.bytes('video');
        if (size > max) {
            throw new common_1.BadRequestException({ error: { code: 'file_too_large', message: (0, upload_limits_1.tooLargeMessage)(size, max, 'This video') } });
        }
        return size;
    }
    async afterStore(saving) {
        const saved = await saving;
        void this.limits.checkWarning('storage');
        return saved;
    }
    async storeUpload(file, folder, ext, body = file.buffer) {
        const key = `t/${(0, async_context_1.getContext)().tenantId}/${folder}/${(0, crypto_1.randomUUID)()}${ext}`;
        if (this.bunny.configured) {
            const obj = await this.bunny.upload(key, body, media_file_type_1.MEDIA_TYPES[ext]);
            return { url: obj.url, key: obj.key };
        }
        const dir = (0, path_1.join)(UPLOAD_ROOT, 't', (0, async_context_1.getContext)().tenantId, folder);
        (0, fs_1.mkdirSync)(dir, { recursive: true });
        (0, fs_1.writeFileSync)((0, path_1.join)(UPLOAD_ROOT, key), body);
        return { url: `/uploads/${key}`, key };
    }
    getText(id) {
        return this.svc.getText(id);
    }
    async uploadTextImage(id, file) {
        if (!file) {
            throw new common_1.BadRequestException({ error: { code: 'no_file', message: 'No image file was provided.' } });
        }
        realExtension(file, 'gallery', TEXT_IMAGE_TYPES_MESSAGE);
        const webp = await (0, image_optimise_1.optimiseImage)(file.buffer, 'textImage');
        await this.limits.assertRoomForBytes(webp.length);
        const { url } = await this.storeUpload(file, 'text-images', '.webp', webp);
        return this.afterStore(this.svc.addTextImage(id, { url, sizeBytes: webp.length }));
    }
    updateText(id, dto) {
        return this.svc.updateText(id, dto);
    }
    getYoutube(id) {
        return this.svc.getYoutube(id);
    }
    putYoutube(id, dto) {
        return this.svc.putYoutube(id, dto);
    }
    getExternalLink(id) {
        return this.svc.getExternalLink(id);
    }
    putExternalLink(id, dto) {
        return this.svc.putExternalLink(id, dto);
    }
    async getVideo(id) {
        return this.signBunnyVideo(await this.svc.getVideo(id));
    }
    signBunnyVideo(v) {
        if (v && v.video_provider === 'bunny' && v.video_url && this.stream.configured) {
            v.video_url = this.stream.signedEmbedUrl(this.stream.videoIdFromUrl(v.video_url));
        }
        return v;
    }
    async uploadVideo(id, file) {
        if (!file) {
            throw new common_1.BadRequestException({
                error: { code: 'no_file', message: 'No video file was provided (must be a video/* type).' },
            });
        }
        const ext = realExtension(file, 'videos', 'Only video files can be uploaded to a video lesson.');
        await this.limits.assertRoomForBytes(file.size);
        const { url } = await this.storeUpload(file, 'videos', ext);
        return this.afterStore(this.svc.setVideo(id, {
            url,
            sizeBytes: file.size,
            provider: this.bunny.configured ? 'bunny' : 'local',
        }));
    }
    updateVideo(id, dto) {
        return this.svc.updateVideo(id, Number(dto.min_watch_percent));
    }
    async videoTusTicket(id, dto) {
        const size = await this.assertVideoFits(dto?.size_bytes, dto?.content_type);
        await this.limits.assertRoomForBytes(size);
        if (!this.stream.configured) {
            throw new common_3.UnprocessableEntityException({
                error: { code: 'stream_not_configured', message: 'Video upload is not available right now. Please try again later.' },
            });
        }
        await this.svc.assertVideoUploadable(id);
        const ticket = await this.stream.createTusTicket(`Lesson ${id}`);
        await this.svc.recordVideoTicket(id, ticket.video_id);
        return ticket;
    }
    async finalizeVideo(id, dto) {
        const size = await this.assertVideoFits(dto.size_bytes);
        await this.limits.assertRoomForBytes(size);
        const saved = await this.svc.setVideo(id, {
            url: this.stream.embedUrl(String(dto.video_id)),
            sizeBytes: size,
            provider: 'bunny',
            stream: { videoId: dto.video_id },
        });
        void this.limits.checkWarning('storage');
        return this.signBunnyVideo(saved);
    }
    async videoEncodeStatus(id) {
        const v = await this.svc.getVideo(id);
        const ref = v?.video_url ?? '';
        if (!v || v.video_provider !== 'bunny' || !ref || !this.stream.configured) {
            return { encoding: false, progress: 100, state: 'ready' };
        }
        const guid = (ref.split('/').filter(Boolean).pop() ?? '').split('?')[0];
        let s;
        try {
            s = await this.stream.getStatus(guid);
        }
        catch (err) {
            this.logger.warn(`Bunny encode status check failed for video ${guid} (lesson ${id}): ${err?.message ?? err}`);
            return { encoding: true, progress: 0, state: 'check_failed' };
        }
        const error = s.status === 5 || s.status === 6;
        const done = s.status >= 4 && !error;
        await this.videoStatus.saveFromCheck(id, guid, s);
        if (done && !v.size_confirmed)
            void this.limits.checkWarning('storage');
        const state = error ? 'error' : done ? 'ready' : s.status <= 1 ? 'queued' : 'processing';
        return {
            encoding: !done && !error,
            progress: done ? 100 : error ? 0 : (s.encodeProgress ?? 0),
            state: state,
        };
    }
    getAudio(id) {
        return this.svc.getAudio(id);
    }
    async uploadAudio(id, file) {
        if (!file) {
            throw new common_1.BadRequestException({
                error: { code: 'no_file', message: 'No audio file was provided.' },
            });
        }
        const format = audioFormat(file.originalname, file.mimetype);
        if (!format) {
            throw new common_1.BadRequestException({
                error: { code: 'unsupported_audio', message: 'Only MP3 and M4A audio files are supported.' },
            });
        }
        const ext = realExtension(file, 'audio', 'Only MP3 and M4A audio files are supported.');
        await this.limits.assertRoomForBytes(file.size);
        const durationSeconds = await (0, audio_length_1.audioLengthSeconds)(file.buffer, file.mimetype);
        const { url } = await this.storeUpload(file, 'audio', ext);
        return this.afterStore(this.svc.setAudio(id, {
            url,
            fileName: file.originalname,
            sizeBytes: file.size,
            format,
            durationSeconds,
        }));
    }
    updateAudio(id, dto) {
        return this.svc.updateAudio(id, {
            minListenPercent: dto.min_listen_percent === undefined ? undefined : Number(dto.min_listen_percent),
            thumbnailUrl: dto.thumbnail_url,
        });
    }
    getPdf(id) {
        return this.svc.getPdf(id);
    }
    async uploadPdf(id, file) {
        if (!file) {
            throw new common_1.BadRequestException({
                error: { code: 'no_file', message: 'No PDF file was provided.' },
            });
        }
        const ext = realExtension(file, 'pdf', 'Only PDF files can be uploaded to a PDF lesson.');
        const pageCount = await pdfPageCount(file.buffer);
        await this.limits.assertRoomForBytes(file.size);
        const { url } = await this.storeUpload(file, 'pdf', ext);
        return this.afterStore(this.svc.setPdf(id, {
            url,
            fileName: file.originalname,
            sizeBytes: file.size,
            pageCount,
        }));
    }
    updatePdf(id, dto) {
        const minPagesRead = dto.min_pages_read === undefined
            ? undefined
            : dto.min_pages_read === null
                ? null
                : Math.max(1, Math.floor(Number(dto.min_pages_read)) || 1);
        return this.svc.updatePdf(id, !!dto.auto_complete_on_last_page, minPagesRead);
    }
    getGallery(id) {
        return this.svc.getGallery(id);
    }
    async uploadGallery(id, files) {
        if (!files?.length) {
            throw new common_1.BadRequestException({
                error: { code: 'no_file', message: 'No image files were provided.' },
            });
        }
        files.forEach((f) => realExtension(f, 'gallery', GALLERY_TYPES_MESSAGE));
        const webps = [];
        for (const f of files)
            webps.push(await (0, image_optimise_1.optimiseImage)(f.buffer, 'gallery'));
        await this.limits.assertRoomForBytes(webps.reduce((sum, w) => sum + w.length, 0));
        const stored = [];
        for (const [i, f] of files.entries()) {
            const { url } = await this.storeUpload(f, 'gallery', '.webp', webps[i]);
            stored.push({ url, fileName: f.originalname, sizeBytes: webps[i].length });
        }
        return this.afterStore(this.svc.addGalleryImages(id, stored));
    }
    updateGallery(id, dto) {
        if (Array.isArray(dto.order))
            return this.svc.reorderGallery(id, dto.order);
        const minImagesViewed = dto.min_images_viewed === undefined
            ? undefined
            : dto.min_images_viewed === null
                ? null
                : Math.max(1, Math.floor(Number(dto.min_images_viewed)) || 1);
        return this.svc.setGalleryMinImages(id, minImagesViewed);
    }
    updateGalleryImage(id, imageId, dto) {
        return this.svc.updateGalleryImage(id, imageId, dto.caption ?? null);
    }
    removeGalleryImage(id, imageId) {
        return this.svc.removeGalleryImage(id, imageId);
    }
};
exports.LessonContentController = LessonContentController;
__decorate([
    (0, common_1.Get)(':id/text'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get text lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "getText", null);
__decorate([
    (0, common_1.Post)(':id/text/images'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, swagger_1.ApiOperation)({ summary: 'Upload an image for a text lesson' }),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('galleryImage', {
        label: 'This image',
        accept: (mt) => /^image\//.test(mt) && mt !== 'image/svg+xml',
        typeMessage: TEXT_IMAGE_TYPES_MESSAGE,
    })),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "uploadTextImage", null);
__decorate([
    (0, common_1.Patch)(':id/text'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update text lesson content (autosave)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.UpdateTextDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "updateText", null);
__decorate([
    (0, common_1.Get)(':id/youtube'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get YouTube lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "getYoutube", null);
__decorate([
    (0, common_1.Put)(':id/youtube'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Create or replace YouTube lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.PutYoutubeDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "putYoutube", null);
__decorate([
    (0, common_1.Get)(':id/external-link'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get external-link lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "getExternalLink", null);
__decorate([
    (0, common_1.Put)(':id/external-link'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Create or replace external-link lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.PutExternalLinkDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "putExternalLink", null);
__decorate([
    (0, common_1.Get)(':id/video'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get video lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "getVideo", null);
__decorate([
    (0, common_1.Post)(':id/video'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, swagger_1.ApiOperation)({ summary: 'Upload a video file for a video lesson' }),
    (0, common_1.UseGuards)(MultipartVideoGuard),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('video', {
        label: 'This video',
        accept: (mt) => /^video\//.test(mt),
        typeMessage: VIDEO_TYPE_MESSAGE,
    })),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "uploadVideo", null);
__decorate([
    (0, common_1.Patch)(':id/video'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update video lesson options (min watch %)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.UpdateVideoSettingsDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "updateVideo", null);
__decorate([
    (0, common_1.Post)(':id/video/tus-ticket'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Create a Bunny Stream video + signed TUS ticket for direct browser upload' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.VideoTusTicketDto]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "videoTusTicket", null);
__decorate([
    (0, common_1.Post)(':id/video/finalize'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Persist a Bunny Stream video after the direct upload completes' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.FinalizeVideoDto]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "finalizeVideo", null);
__decorate([
    (0, common_1.Get)(':id/video/encode-status'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Poll Bunny Stream transcode progress for a video lesson' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "videoEncodeStatus", null);
__decorate([
    (0, common_1.Get)(':id/audio'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get audio lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "getAudio", null);
__decorate([
    (0, common_1.Post)(':id/audio'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, swagger_1.ApiOperation)({ summary: 'Upload an audio file (mp3 or m4a) for an audio lesson' }),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('audio', {
        label: 'This audio file',
        accept: (mt) => /^audio\//.test(mt),
        typeMessage: 'Only audio files (MP3 or M4A) can be uploaded to an audio lesson.',
    })),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "uploadAudio", null);
__decorate([
    (0, common_1.Patch)(':id/audio'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update audio lesson options (min listen %, thumbnail)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.UpdateAudioSettingsDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "updateAudio", null);
__decorate([
    (0, common_1.Get)(':id/pdf'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get PDF lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "getPdf", null);
__decorate([
    (0, common_1.Post)(':id/pdf'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, swagger_1.ApiOperation)({ summary: 'Upload a PDF file for a PDF lesson' }),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('pdf', {
        label: 'This PDF',
        accept: (mt) => mt === 'application/pdf',
        typeMessage: 'Only PDF files can be uploaded to a PDF lesson.',
    })),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.UploadedFile)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "uploadPdf", null);
__decorate([
    (0, common_1.Patch)(':id/pdf'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update PDF lesson options' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.UpdatePdfSettingsDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "updatePdf", null);
__decorate([
    (0, common_1.Get)(':id/gallery'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get image-gallery lesson content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "getGallery", null);
__decorate([
    (0, common_1.Post)(':id/gallery'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiConsumes)('multipart/form-data'),
    (0, swagger_1.ApiOperation)({ summary: 'Upload one or more images to a gallery lesson' }),
    (0, common_1.UseInterceptors)((0, limited_upload_interceptor_1.LimitedUpload)('galleryImage', {
        label: 'Each gallery image',
        multiple: true,
        accept: (mt) => /^image\//.test(mt) && mt !== 'image/svg+xml',
        typeMessage: GALLERY_TYPES_MESSAGE,
    })),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.UploadedFiles)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Array]),
    __metadata("design:returntype", Promise)
], LessonContentController.prototype, "uploadGallery", null);
__decorate([
    (0, common_1.Patch)(':id/gallery'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Reorder gallery images or set the completion rule' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_content_dto_1.UpdateGalleryDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "updateGallery", null);
__decorate([
    (0, common_1.Patch)(':id/gallery/:imageId'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update a gallery image caption' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Param)('imageId')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, lesson_content_dto_1.UpdateGalleryImageDto]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "updateGalleryImage", null);
__decorate([
    (0, common_1.Delete)(':id/gallery/:imageId'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Remove an image from a gallery lesson' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Param)('imageId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], LessonContentController.prototype, "removeGalleryImage", null);
exports.LessonContentController = LessonContentController = LessonContentController_1 = __decorate([
    (0, swagger_1.ApiTags)('lesson-content'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin/lessons'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard, course_access_guard_1.CourseAccessGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    __metadata("design:paramtypes", [lesson_content_service_1.LessonContentService,
        bunny_storage_service_1.BunnyStorageService,
        bunny_stream_service_1.BunnyStreamService,
        workspace_limits_service_1.WorkspaceLimitsService,
        video_status_service_1.VideoStatusService,
        upload_limits_service_1.UploadLimitsService])
], LessonContentController);
//# sourceMappingURL=lesson-content.controller.js.map