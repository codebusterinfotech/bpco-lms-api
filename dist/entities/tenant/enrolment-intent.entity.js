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
exports.EnrolmentIntent = void 0;
const typeorm_1 = require("typeorm");
let EnrolmentIntent = class EnrolmentIntent {
    id;
    courseId;
    userId;
    sourceType;
    sourceDepartmentId;
    sourceCohortId;
    requestedBy;
    requestedDueDate;
    resolution;
    resultingEnrolmentId;
    createdAt;
};
exports.EnrolmentIntent = EnrolmentIntent;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], EnrolmentIntent.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], EnrolmentIntent.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], EnrolmentIntent.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'source_type', type: 'varchar', length: 15 }),
    __metadata("design:type", String)
], EnrolmentIntent.prototype, "sourceType", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'source_department_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], EnrolmentIntent.prototype, "sourceDepartmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'source_cohort_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], EnrolmentIntent.prototype, "sourceCohortId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'requested_by', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], EnrolmentIntent.prototype, "requestedBy", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'requested_due_date', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], EnrolmentIntent.prototype, "requestedDueDate", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], EnrolmentIntent.prototype, "resolution", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'resulting_enrolment_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], EnrolmentIntent.prototype, "resultingEnrolmentId", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], EnrolmentIntent.prototype, "createdAt", void 0);
exports.EnrolmentIntent = EnrolmentIntent = __decorate([
    (0, typeorm_1.Entity)({ name: 'enrolment_intents' })
], EnrolmentIntent);
//# sourceMappingURL=enrolment-intent.entity.js.map