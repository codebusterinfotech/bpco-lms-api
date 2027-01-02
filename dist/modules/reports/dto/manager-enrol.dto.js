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
exports.ManagerEnrolDto = void 0;
const class_validator_1 = require("class-validator");
const raw_value_decorator_1 = require("../../../common/decorators/raw-value.decorator");
const due_date_dto_1 = require("../../enrolments/dto/due-date.dto");
const present = (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined);
class ManagerEnrolDto {
    course_id;
    user_ids;
    due_date_mode;
    due_date_value;
    notify_in_app;
}
exports.ManagerEnrolDto = ManagerEnrolDto;
__decorate([
    (0, class_validator_1.IsUUID)('all', { message: 'course_id must be a valid course id.' }),
    __metadata("design:type", String)
], ManagerEnrolDto.prototype, "course_id", void 0);
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'user_ids must list user ids.' }),
    __metadata("design:type", Array)
], ManagerEnrolDto.prototype, "user_ids", void 0);
__decorate([
    present,
    (0, class_validator_1.IsIn)(due_date_dto_1.DUE_DATE_MODES, { message: `due_date_mode must be one of: ${due_date_dto_1.DUE_DATE_MODES.join(', ')}.` }),
    __metadata("design:type", String)
], ManagerEnrolDto.prototype, "due_date_mode", void 0);
__decorate([
    (0, class_validator_1.Validate)(due_date_dto_1.DueDateValueRule),
    __metadata("design:type", Object)
], ManagerEnrolDto.prototype, "due_date_value", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], ManagerEnrolDto.prototype, "notify_in_app", void 0);
//# sourceMappingURL=manager-enrol.dto.js.map