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
exports.LessonProgress = void 0;
const typeorm_1 = require("typeorm");
let LessonProgress = class LessonProgress {
    id;
    enrolmentId;
    lessonId;
    userId;
    courseId;
    status;
    videoPositionSeconds;
    videoMaxSeenSeconds;
    audioPositionSeconds;
    audioMaxSeenSeconds;
    pdfLastPage;
    pdfMaxPageReached;
    galleryPosition;
    galleryMaxSeen;
    gallerySeenImageIds;
    textScrolledToBottom;
    youtubeMaxPercent;
    youtubeMaxSeenSeconds;
    externalLinkVisited;
    externalLinkOpenedAt;
    completionMethod;
    latestAttemptId;
    bestScorePercent;
    timeSpentSeconds;
    firstAccessedAt;
    lastAccessedAt;
    progressSavedAt;
    playAllowanceSeconds;
    completedAt;
    createdAt;
    updatedAt;
};
exports.LessonProgress = LessonProgress;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], LessonProgress.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolment_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonProgress.prototype, "enrolmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonProgress.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonProgress.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonProgress.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, default: 'not_started' }),
    __metadata("design:type", String)
], LessonProgress.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'video_position_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "videoPositionSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'video_max_seen_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "videoMaxSeenSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'audio_position_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "audioPositionSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'audio_max_seen_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "audioMaxSeenSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'pdf_last_page', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "pdfLastPage", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'pdf_max_page_reached', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "pdfMaxPageReached", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'gallery_position', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "galleryPosition", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'gallery_max_seen', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "galleryMaxSeen", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'gallery_seen_image_ids', type: 'uuid', array: true, default: () => "'{}'" }),
    __metadata("design:type", Array)
], LessonProgress.prototype, "gallerySeenImageIds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'text_scrolled_to_bottom', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], LessonProgress.prototype, "textScrolledToBottom", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'youtube_max_percent', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "youtubeMaxPercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'youtube_max_seen_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "youtubeMaxSeenSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'external_link_visited', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], LessonProgress.prototype, "externalLinkVisited", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'external_link_opened_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "externalLinkOpenedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'completion_method', type: 'varchar', length: 20, nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "completionMethod", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'latest_attempt_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "latestAttemptId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'best_score_percent', type: 'decimal', precision: 5, scale: 2, nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "bestScorePercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'time_spent_seconds', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], LessonProgress.prototype, "timeSpentSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'first_accessed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "firstAccessedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_accessed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "lastAccessedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'progress_saved_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "progressSavedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'play_allowance_seconds', type: 'double precision', default: 0 }),
    __metadata("design:type", Number)
], LessonProgress.prototype, "playAllowanceSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'completed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonProgress.prototype, "completedAt", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonProgress.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonProgress.prototype, "updatedAt", void 0);
exports.LessonProgress = LessonProgress = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_progress' })
], LessonProgress);
//# sourceMappingURL=lesson-progress.entity.js.map