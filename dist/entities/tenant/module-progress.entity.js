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
exports.ModuleProgress = void 0;
const typeorm_1 = require("typeorm");
let ModuleProgress = class ModuleProgress {
    id;
    enrolmentId;
    moduleId;
    userId;
    courseId;
    lessonsCompleted;
    totalRequiredLessons;
    status;
    completedAt;
    createdAt;
    updatedAt;
};
exports.ModuleProgress = ModuleProgress;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], ModuleProgress.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolment_id', type: 'uuid' }),
    __metadata("design:type", String)
], ModuleProgress.prototype, "enrolmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'module_id', type: 'uuid' }),
    __metadata("design:type", String)
], ModuleProgress.prototype, "moduleId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], ModuleProgress.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], ModuleProgress.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lessons_completed', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], ModuleProgress.prototype, "lessonsCompleted", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'total_required_lessons', type: 'int' }),
    __metadata("design:type", Number)
], ModuleProgress.prototype, "totalRequiredLessons", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20, default: 'not_started' }),
    __metadata("design:type", String)
], ModuleProgress.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'completed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], ModuleProgress.prototype, "completedAt", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], ModuleProgress.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], ModuleProgress.prototype, "updatedAt", void 0);
exports.ModuleProgress = ModuleProgress = __decorate([
    (0, typeorm_1.Entity)({ name: 'module_progress' })
], ModuleProgress);
//# sourceMappingURL=module-progress.entity.js.map