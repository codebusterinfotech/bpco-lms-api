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
exports.LessonGalleryImage = void 0;
const typeorm_1 = require("typeorm");
let LessonGalleryImage = class LessonGalleryImage {
    id;
    lessonId;
    storageKey;
    fileName;
    fileSizeBytes;
    caption;
    sortOrder;
    width;
    height;
    createdAt;
};
exports.LessonGalleryImage = LessonGalleryImage;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], LessonGalleryImage.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonGalleryImage.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_key', type: 'varchar', length: 500 }),
    __metadata("design:type", String)
], LessonGalleryImage.prototype, "storageKey", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_name', type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], LessonGalleryImage.prototype, "fileName", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_size_bytes', type: 'bigint' }),
    __metadata("design:type", String)
], LessonGalleryImage.prototype, "fileSizeBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'caption', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], LessonGalleryImage.prototype, "caption", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'sort_order', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], LessonGalleryImage.prototype, "sortOrder", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'width', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonGalleryImage.prototype, "width", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'height', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonGalleryImage.prototype, "height", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonGalleryImage.prototype, "createdAt", void 0);
exports.LessonGalleryImage = LessonGalleryImage = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_gallery_images' })
], LessonGalleryImage);
//# sourceMappingURL=lesson-gallery-image.entity.js.map