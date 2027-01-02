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
exports.FlagQuestionDto = exports.SaveAnswersDto = exports.QuizAnswerDto = exports.SavePositionDto = void 0;
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const raw_value_decorator_1 = require("../../../common/decorators/raw-value.decorator");
const finite = { allowNaN: false, allowInfinity: false };
class SavePositionDto {
    time_spent_delta_seconds;
    position_seconds;
    max_seen_seconds;
    played_seconds;
    last_page;
    max_page_reached;
    position;
    max_seen;
    max_percent;
    scrolled_to_bottom;
    link_opened_at;
    link_confirmed;
}
exports.SavePositionDto = SavePositionDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "time_spent_delta_seconds", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "position_seconds", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "max_seen_seconds", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "played_seconds", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "last_page", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "max_page_reached", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "position", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "max_seen", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)(finite),
    __metadata("design:type", Object)
], SavePositionDto.prototype, "max_percent", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], SavePositionDto.prototype, "scrolled_to_bottom", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], SavePositionDto.prototype, "link_opened_at", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], SavePositionDto.prototype, "link_confirmed", void 0);
class QuizAnswerDto {
    question_id;
    selected_option_ids;
}
exports.QuizAnswerDto = QuizAnswerDto;
__decorate([
    (0, class_validator_1.IsUUID)('all', { message: 'question_id must be a question id.' }),
    __metadata("design:type", String)
], QuizAnswerDto.prototype, "question_id", void 0);
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)('all', { each: true, message: 'selected_option_ids must list option ids.' }),
    __metadata("design:type", Array)
], QuizAnswerDto.prototype, "selected_option_ids", void 0);
class SaveAnswersDto {
    answers;
}
exports.SaveAnswersDto = SaveAnswersDto;
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ValidateNested)({ each: true }),
    (0, class_transformer_1.Type)(() => QuizAnswerDto),
    __metadata("design:type", Array)
], SaveAnswersDto.prototype, "answers", void 0);
class FlagQuestionDto {
    question_id;
    flagged;
}
exports.FlagQuestionDto = FlagQuestionDto;
__decorate([
    (0, class_validator_1.IsUUID)('all', { message: 'question_id must be a question id.' }),
    __metadata("design:type", String)
], FlagQuestionDto.prototype, "question_id", void 0);
__decorate([
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], FlagQuestionDto.prototype, "flagged", void 0);
//# sourceMappingURL=learner-progress.dto.js.map