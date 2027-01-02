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
exports.LessonPdf = void 0;
const typeorm_1 = require("typeorm");
let LessonPdf = class LessonPdf {
    lessonId;
    storageKey;
    fileName;
    fileSizeBytes;
    pageCount;
    thumbnailUrl;
    autoCompleteOnLastPage;
    minPagesRead;
    createdAt;
    updatedAt;
};
exports.LessonPdf = LessonPdf;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'lesson_id', type: 'uuid' }),
    __metadata("design:type", String)
], LessonPdf.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_key', type: 'varchar', length: 500 }),
    __metadata("design:type", String)
], LessonPdf.prototype, "storageKey", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_name', type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], LessonPdf.prototype, "fileName", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'file_size_bytes', type: 'bigint' }),
    __metadata("design:type", String)
], LessonPdf.prototype, "fileSizeBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'page_count', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonPdf.prototype, "pageCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'thumbnail_url', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], LessonPdf.prototype, "thumbnailUrl", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'auto_complete_on_last_page', type: 'boolean', default: true }),
    __metadata("design:type", Boolean)
], LessonPdf.prototype, "autoCompleteOnLastPage", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'min_pages_read', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], LessonPdf.prototype, "minPagesRead", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonPdf.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], LessonPdf.prototype, "updatedAt", void 0);
exports.LessonPdf = LessonPdf = __decorate([
    (0, typeorm_1.Entity)({ name: 'lesson_pdf' })
], LessonPdf);
//# sourceMappingURL=lesson-pdf.entity.js.map