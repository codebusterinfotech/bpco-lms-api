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
exports.ReorderCoursesDto = exports.CourseListQueryDto = exports.DestructiveImpactDto = exports.DESTRUCTIVE_ACTIONS = exports.AddCollaboratorDto = exports.ReassignOwnerDto = exports.ArchiveCourseDto = exports.UpdateCourseDto = exports.CreateCourseDto = exports.AUDIENCE_GENDERS = exports.CLOSED_ACCESS_MODES = exports.RE_ENROLMENT_POLICIES = exports.SCHEDULE_DATE_MODES = exports.SCHEDULE_GRANULARITIES = exports.DRIP_MODES = void 0;
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
exports.DRIP_MODES = [
    'free',
    'sequential_lesson',
    'sequential_module',
    'scheduled',
    'scheduled_and_sequential',
];
exports.SCHEDULE_GRANULARITIES = ['module', 'lesson'];
exports.SCHEDULE_DATE_MODES = ['relative_enrolment', 'absolute'];
exports.RE_ENROLMENT_POLICIES = ['auto_renew', 'notify_only', 'none'];
exports.CLOSED_ACCESS_MODES = ['completed_only', 'all', 'none'];
exports.AUDIENCE_GENDERS = ['male', 'female'];
class CreateCourseDto {
    title;
    short_description;
    category_id;
    slug;
}
exports.CreateCourseDto = CreateCourseDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], CreateCourseDto.prototype, "title", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(240),
    __metadata("design:type", String)
], CreateCourseDto.prototype, "short_description", void 0);
__decorate([
    (0, swagger_1.ApiProperty)(),
    (0, class_validator_1.IsUUID)('all', { message: 'Choose a category for the course.' }),
    __metadata("design:type", String)
], CreateCourseDto.prototype, "category_id", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Optional; made from the title when left out' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], CreateCourseDto.prototype, "slug", void 0);
class UpdateCourseDto {
    title;
    short_description;
    full_description;
    cover_image_url;
    thumbnail_url;
    category_id;
    slug;
    estimated_duration_minutes;
    default_due_date_offset_days;
    validity_period_days;
    re_enrolment_policy;
    closed_access;
    drip_mode;
    schedule_granularity;
    schedule_date_mode;
    signatory_name_override;
    signatory_title_override;
    signatory_image_url_override;
    issues_certificate;
    issue_to_completed;
    certificate_template_override_title;
    certificate_template_override_subtitle;
    certificate_signatory_override_id;
    audience_designation_ids;
    audience_genders;
}
exports.UpdateCourseDto = UpdateCourseDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], UpdateCourseDto.prototype, "title", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(240),
    __metadata("design:type", String)
], UpdateCourseDto.prototype, "short_description", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'TipTap HTML; sanitized server-side' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], UpdateCourseDto.prototype, "full_description", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Cover image: Bunny storage key, absolute URL, or data URL' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "cover_image_url", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Square thumbnail: Bunny storage key, absolute URL, or data URL' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "thumbnail_url", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined),
    (0, class_validator_1.IsUUID)('all', { message: 'Choose a category for the course.' }),
    __metadata("design:type", String)
], UpdateCourseDto.prototype, "category_id", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Editable only while status=draft' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], UpdateCourseDto.prototype, "slug", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "estimated_duration_minutes", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "default_due_date_offset_days", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1, { message: 'Validity period must be at least 1 day. Leave it empty if a completion should never expire.' }),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "validity_period_days", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.RE_ENROLMENT_POLICIES }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.RE_ENROLMENT_POLICIES),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "re_enrolment_policy", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.CLOSED_ACCESS_MODES }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.CLOSED_ACCESS_MODES),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "closed_access", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.DRIP_MODES }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.DRIP_MODES),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "drip_mode", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.SCHEDULE_GRANULARITIES, nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.SCHEDULE_GRANULARITIES),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "schedule_granularity", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.SCHEDULE_DATE_MODES, nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.SCHEDULE_DATE_MODES),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "schedule_date_mode", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "signatory_name_override", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "signatory_title_override", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "signatory_image_url_override", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateCourseDto.prototype, "issues_certificate", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateCourseDto.prototype, "issue_to_completed", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "certificate_template_override_title", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "certificate_template_override_subtitle", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ nullable: true }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", Object)
], UpdateCourseDto.prototype, "certificate_signatory_override_id", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ type: [Number], description: 'Ids of the designations the course is for: their people get it (SW61); [] = nobody by a tick' }),
    (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayUnique)(),
    (0, class_validator_1.ArrayMaxSize)(1000),
    (0, class_validator_1.IsInt)({ each: true }),
    __metadata("design:type", Array)
], UpdateCourseDto.prototype, "audience_designation_ids", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.AUDIENCE_GENDERS, isArray: true, description: 'The genders the course is for; [] = nobody by a tick (SW64)' }),
    (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayUnique)(),
    (0, class_validator_1.IsIn)(exports.AUDIENCE_GENDERS, { each: true }),
    __metadata("design:type", Array)
], UpdateCourseDto.prototype, "audience_genders", void 0);
class ArchiveCourseDto {
    reason;
}
exports.ArchiveCourseDto = ArchiveCourseDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ArchiveCourseDto.prototype, "reason", void 0);
class ReassignOwnerDto {
    owner_id;
}
exports.ReassignOwnerDto = ReassignOwnerDto;
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], ReassignOwnerDto.prototype, "owner_id", void 0);
class AddCollaboratorDto {
    user_id;
}
exports.AddCollaboratorDto = AddCollaboratorDto;
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], AddCollaboratorDto.prototype, "user_id", void 0);
exports.DESTRUCTIVE_ACTIONS = [
    'delete_module',
    'delete_lesson',
    'edit_quiz_question',
    'edit_quiz_pass_mark',
    'replace_video',
];
class DestructiveImpactDto {
    action;
    target_id;
}
exports.DestructiveImpactDto = DestructiveImpactDto;
__decorate([
    (0, class_validator_1.IsIn)(exports.DESTRUCTIVE_ACTIONS),
    __metadata("design:type", Object)
], DestructiveImpactDto.prototype, "action", void 0);
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], DestructiveImpactDto.prototype, "target_id", void 0);
class CourseListQueryDto {
    status;
    category_id;
    owner_id;
    sort;
    cursor;
    limit;
}
exports.CourseListQueryDto = CourseListQueryDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: ['draft', 'published', 'archived', 'all'] }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['draft', 'published', 'archived', 'all']),
    __metadata("design:type", String)
], CourseListQueryDto.prototype, "status", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], CourseListQueryDto.prototype, "category_id", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ description: 'Tenant Admin only; ignored for Instructor' }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], CourseListQueryDto.prototype, "owner_id", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: ['created_at_desc', 'updated_at_desc', 'title_asc', 'sort_order_asc'] }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['created_at_desc', 'updated_at_desc', 'title_asc', 'sort_order_asc']),
    __metadata("design:type", String)
], CourseListQueryDto.prototype, "sort", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], CourseListQueryDto.prototype, "cursor", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], CourseListQueryDto.prototype, "limit", void 0);
class ReorderCoursesDto {
    order;
}
exports.ReorderCoursesDto = ReorderCoursesDto;
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'order must list course ids.' }),
    __metadata("design:type", Array)
], ReorderCoursesDto.prototype, "order", void 0);
//# sourceMappingURL=course.dto.js.map