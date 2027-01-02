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
exports.LessonTextImage = void 0;
const typeorm_1 = require("typeorm");
let LessonTextImage = class LessonTextImage {
    id;
    lessonId;
    storageKey;
    fileSizeBytes;
    unusedSince;
    createdAt;
};
exports.LessonTextImage = LessonTextImage;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], LessonTextImage.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonTextImage.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_key', type: 'varchar', length: 500 }),
    __metadata("design:type", String)
], LessonTextImage.prototype, "storageKey", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_size_bytes', type: 'bigint', default: 0 }),
    __metadata("design:type", String)
], LessonTextImage.prototype, "fileSizeBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'unused_since', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], LessonTextImage.prototype, "unusedSince", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonTextImage.prototype, "createdAt", void 0);
exports.LessonTextImage = LessonTextImage = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_text_images' })
], LessonTextImage);
//# sourceMappingURL=lesson-text-image.entity.js.map