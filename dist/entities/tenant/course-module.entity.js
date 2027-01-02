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
exports.CourseModule = void 0;
const typeorm_1 = require("typeorm");
let CourseModule = class CourseModule {
    id;
    courseId;
    title;
    description;
    sortOrder;
    unlockOffsetDays;
    unlockDate;
    lessonCount;
    storageBytes;
    createdAt;
    updatedAt;
    deletedAt;
};
exports.CourseModule = CourseModule;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], CourseModule.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], CourseModule.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], CourseModule.prototype, "title", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", Object)
], CourseModule.prototype, "description", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'sort_order', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], CourseModule.prototype, "sortOrder", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'unlock_offset_days', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], CourseModule.prototype, "unlockOffsetDays", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'unlock_date', type: 'date', nullable: true }),
    __metadata("design:type", Object)
], CourseModule.prototype, "unlockDate", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lesson_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], CourseModule.prototype, "lessonCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_bytes', type: 'bigint', default: 0 }),
    __metadata("design:type", String)
], CourseModule.prototype, "storageBytes", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], CourseModule.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], CourseModule.prototype, "updatedAt", void 0);
__decorate([
    (0, typeorm_1.DeleteDateColumn)({ name: 'deleted_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], CourseModule.prototype, "deletedAt", void 0);
exports.CourseModule = CourseModule = __decorate([
    (0, typeorm_1.Entity)({ name: 'modules' })
], CourseModule);
//# sourceMappingURL=course-module.entity.js.map