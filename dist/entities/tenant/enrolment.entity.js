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
exports.Enrolment = void 0;
const typeorm_1 = require("typeorm");
let Enrolment = class Enrolment {
    id;
    courseId;
    userId;
    sourceType;
    sourceDepartmentId;
    sourceCohortId;
    enrolledBy;
    status;
    enrolledAt;
    startedAt;
    completedAt;
    expiresAt;
    cancelledAt;
    cancelledBy;
    dueDate;
    isOverdue;
    overdueFlaggedAt;
    progressPercent;
    lessonsCompletedCount;
    totalRequiredLessons;
    currentLessonId;
    lastAccessedAt;
    previousEnrolmentId;
    preservePriorProgress;
    lastRemindedAt;
    lastRemindedBy;
    createdAt;
    updatedAt;
};
exports.Enrolment = Enrolment;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Enrolment.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], Enrolment.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], Enrolment.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'source_type', type: 'varchar', length: 15 }),
    __metadata("design:type", String)
], Enrolment.prototype, "sourceType", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'source_department_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "sourceDepartmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'source_cohort_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "sourceCohortId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolled_by', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "enrolledBy", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 15, default: 'active' }),
    __metadata("design:type", String)
], Enrolment.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'enrolled_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Enrolment.prototype, "enrolledAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'started_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "startedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'completed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "completedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'expires_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "expiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cancelled_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "cancelledAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cancelled_by', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "cancelledBy", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'due_date', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "dueDate", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'is_overdue', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Enrolment.prototype, "isOverdue", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'overdue_flagged_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "overdueFlaggedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'progress_percent', type: 'decimal', precision: 5, scale: 2, default: 0 }),
    __metadata("design:type", String)
], Enrolment.prototype, "progressPercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lessons_completed_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Enrolment.prototype, "lessonsCompletedCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'total_required_lessons', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Enrolment.prototype, "totalRequiredLessons", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'current_lesson_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "currentLessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_accessed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "lastAccessedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'previous_enrolment_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "previousEnrolmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'preserve_prior_progress', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Enrolment.prototype, "preservePriorProgress", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_reminded_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "lastRemindedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_reminded_by', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Enrolment.prototype, "lastRemindedBy", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Enrolment.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Enrolment.prototype, "updatedAt", void 0);
exports.Enrolment = Enrolment = __decorate([
    (0, typeorm_1.Entity)({ name: 'enrolments' })
], Enrolment);
//# sourceMappingURL=enrolment.entity.js.map