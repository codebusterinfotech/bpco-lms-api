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
exports.CertIssuanceExportDto = exports.CertIssuanceFiltersDto = exports.RevokeCertificateDto = exports.ReissueCertificateDto = exports.CreateSignatoryDto = exports.UpdateSignatoryDto = exports.UpdateCertificateTemplateDto = void 0;
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const raw_value_decorator_1 = require("../../../common/decorators/raw-value.decorator");
const present = (0, class_validator_1.ValidateIf)((_o, v) => v !== undefined);
class UpdateCertificateTemplateDto {
    title;
    subtitle;
    secondary_line;
    primary_color_hex;
    default_signatory_id;
}
exports.UpdateCertificateTemplateDto = UpdateCertificateTemplateDto;
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], UpdateCertificateTemplateDto.prototype, "title", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", Object)
], UpdateCertificateTemplateDto.prototype, "subtitle", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", Object)
], UpdateCertificateTemplateDto.prototype, "secondary_line", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(/^#[0-9A-Fa-f]{6}$/, { message: 'primary_color_hex must be #RRGGBB.' }),
    __metadata("design:type", String)
], UpdateCertificateTemplateDto.prototype, "primary_color_hex", void 0);
__decorate([
    present,
    (0, class_validator_1.IsUUID)('all', { message: 'default_signatory_id must be a signatory id.' }),
    __metadata("design:type", String)
], UpdateCertificateTemplateDto.prototype, "default_signatory_id", void 0);
class UpdateSignatoryDto {
    full_name;
    designation;
    is_default;
}
exports.UpdateSignatoryDto = UpdateSignatoryDto;
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], UpdateSignatoryDto.prototype, "full_name", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], UpdateSignatoryDto.prototype, "designation", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateSignatoryDto.prototype, "is_default", void 0);
class CreateSignatoryDto {
    full_name;
    designation;
    is_default;
}
exports.CreateSignatoryDto = CreateSignatoryDto;
__decorate([
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], CreateSignatoryDto.prototype, "full_name", void 0);
__decorate([
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(120),
    __metadata("design:type", String)
], CreateSignatoryDto.prototype, "designation", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CreateSignatoryDto.prototype, "is_default", void 0);
class ReissueCertificateDto {
    reason;
    notify_learner;
}
exports.ReissueCertificateDto = ReissueCertificateDto;
__decorate([
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ReissueCertificateDto.prototype, "reason", void 0);
__decorate([
    present,
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], ReissueCertificateDto.prototype, "notify_learner", void 0);
class RevokeCertificateDto {
    reason;
}
exports.RevokeCertificateDto = RevokeCertificateDto;
__decorate([
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(2000),
    __metadata("design:type", String)
], RevokeCertificateDto.prototype, "reason", void 0);
class CertIssuanceFiltersDto {
    page;
    page_size;
    sort;
    date_from;
    date_to;
    status;
    search;
    course_id;
    department_id;
    signatory_id;
}
exports.CertIssuanceFiltersDto = CertIssuanceFiltersDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], CertIssuanceFiltersDto.prototype, "page", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    __metadata("design:type", Number)
], CertIssuanceFiltersDto.prototype, "page_size", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(50),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "sort", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "date_from", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "date_to", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, raw_value_decorator_1.RawValue)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "search", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)('all', { message: 'course_id must be a course id.' }),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "course_id", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)('all', { message: 'department_id must be a department id.' }),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "department_id", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)('all', { message: 'signatory_id must be a signatory id.' }),
    __metadata("design:type", String)
], CertIssuanceFiltersDto.prototype, "signatory_id", void 0);
class CertIssuanceExportDto {
    filters;
}
exports.CertIssuanceExportDto = CertIssuanceExportDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsObject)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => CertIssuanceFiltersDto),
    __metadata("design:type", CertIssuanceFiltersDto)
], CertIssuanceExportDto.prototype, "filters", void 0);
//# sourceMappingURL=certificate-admin.dto.js.map