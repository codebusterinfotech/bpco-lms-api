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
exports.CourseCollaborator = void 0;
const typeorm_1 = require("typeorm");
let CourseCollaborator = class CourseCollaborator {
    id;
    courseId;
    userId;
    addedBy;
    addedAt;
};
exports.CourseCollaborator = CourseCollaborator;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], CourseCollaborator.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], CourseCollaborator.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], CourseCollaborator.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'added_by', type: 'uuid' }),
    __metadata("design:type", String)
], CourseCollaborator.prototype, "addedBy", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'added_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], CourseCollaborator.prototype, "addedAt", void 0);
exports.CourseCollaborator = CourseCollaborator = __decorate([
    (0, typeorm_1.Entity)({ name: 'course_collaborators' })
], CourseCollaborator);
//# sourceMappingURL=course-collaborator.entity.js.map