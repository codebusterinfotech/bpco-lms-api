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
exports.QuizAttemptGrant = void 0;
const typeorm_1 = require("typeorm");
let QuizAttemptGrant = class QuizAttemptGrant {
    id;
    quizId;
    enrolmentId;
    grantedBy;
    grantedAt;
};
exports.QuizAttemptGrant = QuizAttemptGrant;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], QuizAttemptGrant.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'quiz_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttemptGrant.prototype, "quizId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolment_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttemptGrant.prototype, "enrolmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'granted_by', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], QuizAttemptGrant.prototype, "grantedBy", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'granted_at', type: 'timestamptz', default: () => 'now()' }),
    __metadata("design:type", Date)
], QuizAttemptGrant.prototype, "grantedAt", void 0);
exports.QuizAttemptGrant = QuizAttemptGrant = __decorate([
    (0, typeorm_1.Entity)({ name: 'quiz_attempt_grants' })
], QuizAttemptGrant);
//# sourceMappingURL=quiz-attempt-grant.entity.js.map