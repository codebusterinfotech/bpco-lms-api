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
exports.BulkDueDateDto = exports.UpdateDueDateDto = exports.DueDateValueRule = exports.DUE_DATE_MODES = void 0;
const class_validator_1 = require("class-validator");
exports.DUE_DATE_MODES = ['relative', 'absolute', 'course_default', 'none'];
let DueDateValueRule = class DueDateValueRule {
    validate(value, args) {
        const mode = args.object.due_date_mode;
        if (mode === 'relative')
            return typeof value === 'number' && Number.isFinite(value);
        if (mode === 'absolute')
            return typeof value === 'string' && !Number.isNaN(Date.parse(value));
        return value === undefined || value === null;
    }
    defaultMessage() {
        return 'due_date_value must be a number of days for "relative", a date for "absolute", and left out otherwise.';
    }
};
exports.DueDateValueRule = DueDateValueRule;
exports.DueDateValueRule = DueDateValueRule = __decorate([
    (0, class_validator_1.ValidatorConstraint)({ name: 'dueDateValue' })
], DueDateValueRule);
class UpdateDueDateDto {
    due_date_mode;
    due_date_value;
}
exports.UpdateDueDateDto = UpdateDueDateDto;
__decorate([
    (0, class_validator_1.IsIn)(exports.DUE_DATE_MODES, { message: `due_date_mode must be one of: ${exports.DUE_DATE_MODES.join(', ')}.` }),
    __metadata("design:type", String)
], UpdateDueDateDto.prototype, "due_date_mode", void 0);
__decorate([
    (0, class_validator_1.Validate)(DueDateValueRule),
    __metadata("design:type", Object)
], UpdateDueDateDto.prototype, "due_date_value", void 0);
class BulkDueDateDto extends UpdateDueDateDto {
    enrolment_ids;
}
exports.BulkDueDateDto = BulkDueDateDto;
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'enrolment_ids must list enrolment ids.' }),
    __metadata("design:type", Array)
], BulkDueDateDto.prototype, "enrolment_ids", void 0);
//# sourceMappingURL=due-date.dto.js.map