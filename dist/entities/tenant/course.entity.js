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
exports.Course = void 0;
const typeorm_1 = require("typeorm");
let Course = class Course {
    id;
    title;
    slug;
    coverImageStorageKey;
    thumbnailStorageKey;
    shortDescription;
    fullDescription;
    fullDescriptionPlain;
    categoryId;
    estimatedDurationMinutes;
    status;
    sortOrder;
    publishedAt;
    archivedAt;
    dripMode;
    scheduleGranularity;
    scheduleDateMode;
    issuesCertificate;
    certificateTemplateOverrideTitle;
    certificateTemplateOverrideSubtitle;
    certificateSignatoryOverrideId;
    signatoryNameOverride;
    signatoryTitleOverride;
    signatoryImageUrlOverride;
    defaultDueDateOffsetDays;
    validityPeriodDays;
    reEnrolmentPolicy;
    closedAccess;
    audienceGenders;
    storageBytes;
    moduleCount;
    lessonCount;
    enrolmentCount;
    completionCount;
    ownerId;
    createdBy;
    createdAt;
    updatedAt;
    deletedAt;
};
exports.Course = Course;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Course.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 120 }),
    __metadata("design:type", String)
], Course.prototype, "title", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 150, unique: true }),
    __metadata("design:type", String)
], Course.prototype, "slug", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cover_image_url', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "coverImageStorageKey", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'thumbnail_url', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "thumbnailStorageKey", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'short_description', type: 'varchar', length: 240 }),
    __metadata("design:type", String)
], Course.prototype, "shortDescription", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'full_description', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "fullDescription", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'full_description_plain', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "fullDescriptionPlain", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'category_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "categoryId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'estimated_duration_minutes', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "estimatedDurationMinutes", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 15, default: 'draft' }),
    __metadata("design:type", String)
], Course.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'sort_order', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Course.prototype, "sortOrder", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'published_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "publishedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'archived_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "archivedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'drip_mode', type: 'varchar', length: 30, default: 'free' }),
    __metadata("design:type", String)
], Course.prototype, "dripMode", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'schedule_granularity', type: 'varchar', length: 15, nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "scheduleGranularity", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'schedule_date_mode', type: 'varchar', length: 20, nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "scheduleDateMode", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'issues_certificate', type: 'boolean', default: true }),
    __metadata("design:type", Boolean)
], Course.prototype, "issuesCertificate", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'certificate_template_override_title', type: 'varchar', length: 120, nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "certificateTemplateOverrideTitle", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'certificate_template_override_subtitle', type: 'varchar', length: 200, nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "certificateTemplateOverrideSubtitle", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'certificate_signatory_override_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "certificateSignatoryOverrideId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'signatory_name_override', type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "signatoryNameOverride", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'signatory_title_override', type: 'varchar', length: 255, nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "signatoryTitleOverride", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'signatory_image_url_override', type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "signatoryImageUrlOverride", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'default_due_date_offset_days', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "defaultDueDateOffsetDays", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'validity_period_days', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "validityPeriodDays", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 're_enrolment_policy', type: 'varchar', length: 20, default: 'none' }),
    __metadata("design:type", String)
], Course.prototype, "reEnrolmentPolicy", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'closed_access', type: 'varchar', length: 20, default: 'completed_only' }),
    __metadata("design:type", String)
], Course.prototype, "closedAccess", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'audience_genders', type: 'varchar', length: 10, array: true, default: () => "'{}'" }),
    __metadata("design:type", Array)
], Course.prototype, "audienceGenders", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_bytes', type: 'bigint', default: 0 }),
    __metadata("design:type", String)
], Course.prototype, "storageBytes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'module_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Course.prototype, "moduleCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lesson_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Course.prototype, "lessonCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolment_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Course.prototype, "enrolmentCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'completion_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Course.prototype, "completionCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'owner_id', type: 'uuid' }),
    __metadata("design:type", String)
], Course.prototype, "ownerId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'created_by', type: 'uuid' }),
    __metadata("design:type", String)
], Course.prototype, "createdBy", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Course.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Course.prototype, "updatedAt", void 0);
__decorate([
    (0, typeorm_1.DeleteDateColumn)({ name: 'deleted_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Course.prototype, "deletedAt", void 0);
exports.Course = Course = __decorate([
    (0, typeorm_1.Entity)({ name: 'courses' })
], Course);
//# sourceMappingURL=course.entity.js.map