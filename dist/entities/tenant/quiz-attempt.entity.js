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
exports.QuizAttempt = void 0;
const typeorm_1 = require("typeorm");
let QuizAttempt = class QuizAttempt {
    id;
    quizId;
    userId;
    enrolmentId;
    attemptNumber;
    totalQuestions;
    totalPoints;
    passMarkPercent;
    earnedPoints;
    correctCount;
    scorePercent;
    passed;
    status;
    startedAt;
    submittedAt;
    timeSpentSeconds;
    createdAt;
};
exports.QuizAttempt = QuizAttempt;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], QuizAttempt.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'quiz_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttempt.prototype, "quizId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttempt.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'enrolment_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttempt.prototype, "enrolmentId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'attempt_number', type: 'int' }),
    __metadata("design:type", Number)
], QuizAttempt.prototype, "attemptNumber", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'total_questions', type: 'int' }),
    __metadata("design:type", Number)
], QuizAttempt.prototype, "totalQuestions", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'total_points', type: 'int' }),
    __metadata("design:type", Number)
], QuizAttempt.prototype, "totalPoints", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'pass_mark_percent', type: 'int' }),
    __metadata("design:type", Number)
], QuizAttempt.prototype, "passMarkPercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'earned_points', type: 'decimal', precision: 8, scale: 2, default: 0 }),
    __metadata("design:type", String)
], QuizAttempt.prototype, "earnedPoints", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'correct_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], QuizAttempt.prototype, "correctCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'score_percent', type: 'decimal', precision: 5, scale: 2, nullable: true }),
    __metadata("design:type", Object)
], QuizAttempt.prototype, "scorePercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'boolean', nullable: true }),
    __metadata("design:type", Object)
], QuizAttempt.prototype, "passed", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 15, default: 'in_progress' }),
    __metadata("design:type", String)
], QuizAttempt.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'started_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], QuizAttempt.prototype, "startedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'submitted_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], QuizAttempt.prototype, "submittedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'time_spent_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], QuizAttempt.prototype, "timeSpentSeconds", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], QuizAttempt.prototype, "createdAt", void 0);
exports.QuizAttempt = QuizAttempt = __decorate([
    (0, typeorm_1.Entity)({ name: 'quiz_attempts' })
], QuizAttempt);
//# sourceMappingURL=quiz-attempt.entity.js.map