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
exports.QuizAttemptAnswer = void 0;
const typeorm_1 = require("typeorm");
let QuizAttemptAnswer = class QuizAttemptAnswer {
    id;
    attemptId;
    questionId;
    selectedOptionIds;
    isCorrect;
    pointsEarned;
    answeredAt;
};
exports.QuizAttemptAnswer = QuizAttemptAnswer;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], QuizAttemptAnswer.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'attempt_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttemptAnswer.prototype, "attemptId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'question_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizAttemptAnswer.prototype, "questionId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'selected_option_ids', type: 'uuid', array: true, default: () => "'{}'" }),
    __metadata("design:type", Array)
], QuizAttemptAnswer.prototype, "selectedOptionIds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'is_correct', type: 'boolean', nullable: true }),
    __metadata("design:type", Object)
], QuizAttemptAnswer.prototype, "isCorrect", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'points_earned', type: 'decimal', precision: 8, scale: 2, nullable: true }),
    __metadata("design:type", Object)
], QuizAttemptAnswer.prototype, "pointsEarned", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'answered_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], QuizAttemptAnswer.prototype, "answeredAt", void 0);
exports.QuizAttemptAnswer = QuizAttemptAnswer = __decorate([
    (0, typeorm_1.Entity)({ name: 'quiz_attempt_answers' })
], QuizAttemptAnswer);
//# sourceMappingURL=quiz-attempt-answer.entity.js.map