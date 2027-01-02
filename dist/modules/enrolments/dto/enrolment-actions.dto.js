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
exports.ReEnrolDto = exports.CancelEnrolmentDto = exports.AssignEnrolmentDto = exports.AssignTargetsDto = void 0;
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const raw_value_decorator_1 = require("../../../common/decorators/raw-value.decorator");
const due_date_dto_1 = require("./due-date.dto");
const present = (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined);
const modeMessage = { message: `due_date_mode must be one of: ${due_date_dto_1.DUE_DATE_MODES.join(', ')}.` };
class AssignTargetsDto {
    user_ids;
    department_ids;
    cohort_ids;
}
exports.AssignTargetsDto = AssignTargetsDto;
__decorate([
    present,
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'Every id in targets.user_ids must be a valid id.' }),
    __metadata("design:type", Array)
], AssignTargetsDto.prototype, "user_ids", void 0);
__decorate([
    present,
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'Every id in targets.department_ids must be a valid id.' }),
    __metadata("design:type", Array)
], AssignTargetsDto.prototype, "department_ids", void 0);
__decorate([
    present,
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'Every id in targets.cohort_ids must be a valid id.' }),
    __metadata("design:type", Array)
], AssignTargetsDto.prototype, "cohort_ids", void 0);
class AssignEnrolmentDto {
    course_id;
    targets;
    due_date_mode;
    due_date_value;
    notify_in_app;
}
exports.AssignEnrolmentDto = AssignEnrolmentDto;
__decorate([
    (0, class_validator_1.IsUUID)('all', { message: 'course_id must be a valid course id.' }),
    __metadata("design:type", String)
], AssignEnrolmentDto.prototype, "course_id", void 0);
__decorate([
    (0, class_validator_1.IsObject)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => AssignTargetsDto),
    __metadata("design:type", AssignTargetsDto)
], AssignEnrolmentDto.prototype, "targets", void 0);
__decorate([
    present,
    (0, class_validator_1.IsIn)(due_date_dto_1.DUE_DATE_MODES, modeMessage),
    __metadata("design:type", String)
], AssignEnrolmentDto.prototype, "due_date_mode", void 0);
__decorate([
    (0, class_validator_1.Validate)(due_date_dto_1.DueDateValueRule),
    __metadata("design:type", Object)
], AssignEnrolmentDto.prototype, "due_date_value", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], AssignEnrolmentDto.prototype, "notify_in_app", void 0);
class CancelEnrolmentDto {
    reason;
}
exports.CancelEnrolmentDto = CancelEnrolmentDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2000),
    __metadata("design:type", Object)
], CancelEnrolmentDto.prototype, "reason", void 0);
class ReEnrolDto {
    due_date_mode;
    due_date_value;
    preserve_prior_progress;
}
exports.ReEnrolDto = ReEnrolDto;
__decorate([
    present,
    (0, class_validator_1.IsIn)(due_date_dto_1.DUE_DATE_MODES, modeMessage),
    __metadata("design:type", String)
], ReEnrolDto.prototype, "due_date_mode", void 0);
__decorate([
    (0, class_validator_1.Validate)(due_date_dto_1.DueDateValueRule),
    __metadata("design:type", Object)
], ReEnrolDto.prototype, "due_date_value", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], ReEnrolDto.prototype, "preserve_prior_progress", void 0);
//# sourceMappingURL=enrolment-actions.dto.js.map