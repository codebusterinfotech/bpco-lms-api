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
exports.LessonVideo = void 0;
const typeorm_1 = require("typeorm");
let LessonVideo = class LessonVideo {
    lessonId;
    videoProvider;
    videoProviderRef;
    fileSizeBytes;
    durationSeconds;
    processingStatus;
    processingProgressPct;
    processingError;
    qualitiesAvailable;
    thumbnailUrl;
    minWatchPercent;
    bunnyPurgedAt;
    sizeConfirmedAt;
    bunnyTotalBytes;
    processingSince;
    statusEventAt;
    stuckAlertSentAt;
    createdAt;
    updatedAt;
};
exports.LessonVideo = LessonVideo;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonVideo.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'video_provider', type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], LessonVideo.prototype, "videoProvider", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'video_provider_ref', type: 'varchar', length: 500 }),
    __metadata("design:type", String)
], LessonVideo.prototype, "videoProviderRef", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_size_bytes', type: 'bigint' }),
    __metadata("design:type", String)
], LessonVideo.prototype, "fileSizeBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'duration_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "durationSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'processing_status', type: 'varchar', length: 20, default: 'queued' }),
    __metadata("design:type", String)
], LessonVideo.prototype, "processingStatus", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'processing_progress_pct', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], LessonVideo.prototype, "processingProgressPct", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'processing_error', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "processingError", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'qualities_available', type: 'jsonb', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "qualitiesAvailable", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'thumbnail_url', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "thumbnailUrl", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'min_watch_percent', type: 'int', default: 90 }),
    __metadata("design:type", Number)
], LessonVideo.prototype, "minWatchPercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'bunny_purged_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "bunnyPurgedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'size_confirmed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "sizeConfirmedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'bunny_total_bytes', type: 'bigint', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "bunnyTotalBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'processing_since', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "processingSince", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'status_event_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "statusEventAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'stuck_alert_sent_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonVideo.prototype, "stuckAlertSentAt", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonVideo.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonVideo.prototype, "updatedAt", void 0);
exports.LessonVideo = LessonVideo = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_video' })
], LessonVideo);
//# sourceMappingURL=lesson-video.entity.js.map