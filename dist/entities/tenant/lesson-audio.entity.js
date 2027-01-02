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
exports.LessonAudio = void 0;
const typeorm_1 = require("typeorm");
let LessonAudio = class LessonAudio {
    lessonId;
    storageKey;
    fileName;
    fileSizeBytes;
    fileFormat;
    durationSeconds;
    minListenPercent;
    thumbnailUrl;
    createdAt;
    updatedAt;
};
exports.LessonAudio = LessonAudio;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonAudio.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_key', type: 'varchar', length: 500 }),
    __metadata("design:type", String)
], LessonAudio.prototype, "storageKey", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_name', type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], LessonAudio.prototype, "fileName", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_size_bytes', type: 'bigint' }),
    __metadata("design:type", String)
], LessonAudio.prototype, "fileSizeBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_format', type: 'varchar', length: 10 }),
    __metadata("design:type", String)
], LessonAudio.prototype, "fileFormat", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'duration_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonAudio.prototype, "durationSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'min_listen_percent', type: 'int', default: 90 }),
    __metadata("design:type", Number)
], LessonAudio.prototype, "minListenPercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'thumbnail_url', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], LessonAudio.prototype, "thumbnailUrl", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonAudio.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonAudio.prototype, "updatedAt", void 0);
exports.LessonAudio = LessonAudio = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_audio' })
], LessonAudio);
//# sourceMappingURL=lesson-audio.entity.js.map