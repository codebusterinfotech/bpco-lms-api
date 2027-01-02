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
exports.BrowserTimeZoneDto = exports.UpdateTenantSettingsDto = void 0;
const class_validator_1 = require("class-validator");
const class_transformer_1 = require("class-transformer");
const quiz_dto_1 = require("../../courses/dto/quiz.dto");
const raw_value_decorator_1 = require("../../../common/decorators/raw-value.decorator");
const present = (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined);
class UpdateTenantSettingsDto {
    allow_lesson_delete_with_progress;
    require_admin_2fa;
    bunny_video_delete_after_days;
    quiz_defaults;
    time_zone;
}
exports.UpdateTenantSettingsDto = UpdateTenantSettingsDto;
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateTenantSettingsDto.prototype, "allow_lesson_delete_with_progress", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateTenantSettingsDto.prototype, "require_admin_2fa", void 0);
__decorate([
    present,
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], UpdateTenantSettingsDto.prototype, "bunny_video_delete_after_days", void 0);
__decorate([
    present,
    (0, class_validator_1.IsObject)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => quiz_dto_1.QuizSettingsDto),
    __metadata("design:type", quiz_dto_1.QuizSettingsDto)
], UpdateTenantSettingsDto.prototype, "quiz_defaults", void 0);
__decorate([
    present,
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(64),
    __metadata("design:type", String)
], UpdateTenantSettingsDto.prototype, "time_zone", void 0);
class BrowserTimeZoneDto {
    time_zone;
}
exports.BrowserTimeZoneDto = BrowserTimeZoneDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(64),
    __metadata("design:type", String)
], BrowserTimeZoneDto.prototype, "time_zone", void 0);
//# sourceMappingURL=tenant-settings.dto.js.map