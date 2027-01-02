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
exports.BulkUserActionDto = exports.BulkUserParamsDto = exports.BULK_USER_ACTIONS = void 0;
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const due_date_dto_1 = require("../../enrolments/dto/due-date.dto");
exports.BULK_USER_ACTIONS = ['transfer_department', 'change_manager', 'activate', 'deactivate', 'enrol'];
class BulkUserParamsDto {
    department_id;
    manager_id;
    course_id;
    due_date_mode;
    due_date_value;
}
exports.BulkUserParamsDto = BulkUserParamsDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)('all', { message: 'params.department_id must be a department id.' }),
    __metadata("design:type", Object)
], BulkUserParamsDto.prototype, "department_id", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)('all', { message: 'params.manager_id must be a user id.' }),
    __metadata("design:type", Object)
], BulkUserParamsDto.prototype, "manager_id", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)('all', { message: 'params.course_id must be a course id.' }),
    __metadata("design:type", String)
], BulkUserParamsDto.prototype, "course_id", void 0);
__decorate([
    (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined),
    (0, class_validator_1.IsIn)(due_date_dto_1.DUE_DATE_MODES),
    __metadata("design:type", String)
], BulkUserParamsDto.prototype, "due_date_mode", void 0);
__decorate([
    (0, class_validator_1.Validate)(due_date_dto_1.DueDateValueRule),
    __metadata("design:type", Object)
], BulkUserParamsDto.prototype, "due_date_value", void 0);
class BulkUserActionDto {
    user_ids;
    action;
    params;
}
exports.BulkUserActionDto = BulkUserActionDto;
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'user_ids must list user ids.' }),
    __metadata("design:type", Array)
], BulkUserActionDto.prototype, "user_ids", void 0);
__decorate([
    (0, class_validator_1.IsIn)(exports.BULK_USER_ACTIONS, { message: `action must be one of: ${exports.BULK_USER_ACTIONS.join(', ')}.` }),
    __metadata("design:type", Object)
], BulkUserActionDto.prototype, "action", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsObject)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => BulkUserParamsDto),
    __metadata("design:type", BulkUserParamsDto)
], BulkUserActionDto.prototype, "params", void 0);
//# sourceMappingURL=bulk-action.dto.js.map