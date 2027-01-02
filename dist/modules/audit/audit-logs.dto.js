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
exports.SignInEventsQueryDto = exports.SIGN_IN_GROUPS = exports.SIGN_IN_RESULTS = exports.AuditLogsQueryDto = exports.AUDIT_CATEGORIES = void 0;
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
exports.AUDIT_CATEGORIES = [
    'user', 'role', 'session', 'login', 'password', 'org', 'department', 'cohort',
    'course', 'module', 'lesson', 'quiz', 'enrolment', 'progress', 'certificate',
    'tenant_config', 'branding', 'notification_settings', 'auth_config',
    'billing', 'plan', 'invoice', 'payment', 'export',
];
class AuditLogsQueryDto {
    category;
    q;
    from;
    to;
    page;
    page_size;
    user_id;
}
exports.AuditLogsQueryDto = AuditLogsQueryDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.AUDIT_CATEGORIES),
    __metadata("design:type", String)
], AuditLogsQueryDto.prototype, "category", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], AuditLogsQueryDto.prototype, "q", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsDateString)(),
    __metadata("design:type", String)
], AuditLogsQueryDto.prototype, "from", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsDateString)(),
    __metadata("design:type", String)
], AuditLogsQueryDto.prototype, "to", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Number)
], AuditLogsQueryDto.prototype, "page", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(100),
    __metadata("design:type", Number)
], AuditLogsQueryDto.prototype, "page_size", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], AuditLogsQueryDto.prototype, "user_id", void 0);
exports.SIGN_IN_RESULTS = ['success', 'failed'];
exports.SIGN_IN_GROUPS = {
    sign_in: ['sign_in'],
    lock: ['account_locked'],
    sign_out: ['sign_out', 'sign_out_all', 'session_ended'],
    password: ['password_reset_requested', 'password_reset', 'password_change_code_sent', 'password_changed'],
    two_factor: [
        'two_factor_verify', 'two_factor_setup', 'two_factor_enabled', 'two_factor_disabled', 'recovery_codes_new',
        'two_factor_reset_requested', 'two_factor_reset_confirmed', 'two_factor_reset_cancelled',
        'two_factor_reset_approved', 'two_factor_reset_done',
    ],
};
class SignInEventsQueryDto {
    event;
    group;
    result;
    user_id;
    q;
    from;
    to;
    page;
    page_size;
}
exports.SignInEventsQueryDto = SignInEventsQueryDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "event", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(Object.keys(exports.SIGN_IN_GROUPS)),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "group", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.SIGN_IN_RESULTS),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "result", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "user_id", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "q", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsDateString)(),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "from", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsDateString)(),
    __metadata("design:type", String)
], SignInEventsQueryDto.prototype, "to", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Number)
], SignInEventsQueryDto.prototype, "page", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(100),
    __metadata("design:type", Number)
], SignInEventsQueryDto.prototype, "page_size", void 0);
//# sourceMappingURL=audit-logs.dto.js.map