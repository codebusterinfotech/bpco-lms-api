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
exports.ListAssignmentsDto = exports.ASSIGNMENT_SHOW = exports.ListPlacesDto = exports.AssignDesignationDto = void 0;
const swagger_1 = require("@nestjs/swagger");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const place_entity_1 = require("../../../entities/tenant/place.entity");
const MAX_INT = 2147483647;
class AssignDesignationDto {
    designationId;
    placeIds;
}
exports.AssignDesignationDto = AssignDesignationDto;
__decorate([
    (0, swagger_1.ApiProperty)({ description: "The company's id of the designation" }),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(MAX_INT),
    __metadata("design:type", Number)
], AssignDesignationDto.prototype, "designationId", void 0);
__decorate([
    (0, swagger_1.ApiProperty)({ type: [Number], description: "The company's ids of the places" }),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayNotEmpty)(),
    (0, class_validator_1.ArrayMaxSize)(200),
    (0, class_validator_1.IsInt)({ each: true }),
    (0, class_validator_1.Min)(1, { each: true }),
    (0, class_validator_1.Max)(MAX_INT, { each: true }),
    __metadata("design:type", Array)
], AssignDesignationDto.prototype, "placeIds", void 0);
class ListPlacesDto {
    q;
    type;
    wing;
}
exports.ListPlacesDto = ListPlacesDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], ListPlacesDto.prototype, "q", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: place_entity_1.PLACE_TYPES }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(place_entity_1.PLACE_TYPES),
    __metadata("design:type", String)
], ListPlacesDto.prototype, "type", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: ['male', 'female'] }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['male', 'female']),
    __metadata("design:type", String)
], ListPlacesDto.prototype, "wing", void 0);
exports.ASSIGNMENT_SHOW = ['any', 'with', 'several', 'none'];
class ListAssignmentsDto {
    q;
    designationId;
    show;
    page;
    pageSize;
}
exports.ListAssignmentsDto = ListAssignmentsDto;
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], ListAssignmentsDto.prototype, "q", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(MAX_INT),
    __metadata("design:type", Number)
], ListAssignmentsDto.prototype, "designationId", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)({ enum: exports.ASSIGNMENT_SHOW }),
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.ASSIGNMENT_SHOW),
    __metadata("design:type", Object)
], ListAssignmentsDto.prototype, "show", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(1000000),
    __metadata("design:type", Number)
], ListAssignmentsDto.prototype, "page", void 0);
__decorate([
    (0, swagger_1.ApiPropertyOptional)(),
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(100),
    __metadata("design:type", Number)
], ListAssignmentsDto.prototype, "pageSize", void 0);
//# sourceMappingURL=user-designations.dto.js.map