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
exports.QuizQuestion = void 0;
const typeorm_1 = require("typeorm");
let QuizQuestion = class QuizQuestion {
    id;
    quizId;
    questionType;
    questionText;
    explanation;
    points;
    partialCreditEnabled;
    sortOrder;
    createdAt;
    updatedAt;
};
exports.QuizQuestion = QuizQuestion;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], QuizQuestion.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'quiz_id', type: 'uuid' }),
    __metadata("design:type", String)
], QuizQuestion.prototype, "quizId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'question_type', type: 'varchar', length: 20 }),
    __metadata("design:type", String)
], QuizQuestion.prototype, "questionType", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'question_text', type: 'text' }),
    __metadata("design:type", String)
], QuizQuestion.prototype, "questionText", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", Object)
], QuizQuestion.prototype, "explanation", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'int', default: 1 }),
    __metadata("design:type", Number)
], QuizQuestion.prototype, "points", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'partial_credit_enabled', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], QuizQuestion.prototype, "partialCreditEnabled", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'sort_order', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], QuizQuestion.prototype, "sortOrder", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], QuizQuestion.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], QuizQuestion.prototype, "updatedAt", void 0);
exports.QuizQuestion = QuizQuestion = __decorate([
    (0, typeorm_1.Entity)({ name: 'quiz_questions' })
], QuizQuestion);
//# sourceMappingURL=quiz-question.entity.js.map