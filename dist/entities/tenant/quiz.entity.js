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
exports.Quiz = void 0;
const typeorm_1 = require("typeorm");
let Quiz = class Quiz {
    id;
    courseId;
    lessonId;
    title;
    description;
    instructions;
    passMarkPercent;
    randomiseQuestionOrder;
    randomiseOptionOrder;
    maxAttempts;
    cooldownHours;
    timeLimitMinutes;
    showCorrectAnswers;
    showExplanations;
    questionsPerScreen;
    allowRetakeAfterPass;
    questionCount;
    totalPoints;
    attemptCount;
    avgScorePercent;
    passRatePercent;
    cachedMostMissedQuestionId;
    cachedStatsLastRecomputedAt;
    createdBy;
    createdAt;
    updatedAt;
};
exports.Quiz = Quiz;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Quiz.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'course_id', type: 'uuid' }),
    __metadata("design:type", String)
], Quiz.prototype, "courseId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lesson_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "lessonId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 255 }),
    __metadata("design:type", String)
], Quiz.prototype, "title", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "description", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "instructions", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'pass_mark_percent', type: 'int', default: 70 }),
    __metadata("design:type", Number)
], Quiz.prototype, "passMarkPercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'randomise_question_order', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Quiz.prototype, "randomiseQuestionOrder", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'randomise_option_order', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Quiz.prototype, "randomiseOptionOrder", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'max_attempts', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "maxAttempts", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cooldown_hours', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "cooldownHours", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'time_limit_minutes', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "timeLimitMinutes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'show_correct_answers', type: 'varchar', length: 20, default: 'always' }),
    __metadata("design:type", String)
], Quiz.prototype, "showCorrectAnswers", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'show_explanations', type: 'boolean', default: true }),
    __metadata("design:type", Boolean)
], Quiz.prototype, "showExplanations", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'questions_per_screen', type: 'varchar', length: 10, default: 'one' }),
    __metadata("design:type", String)
], Quiz.prototype, "questionsPerScreen", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'allow_retake_after_pass', type: 'boolean', default: false }),
    __metadata("design:type", Boolean)
], Quiz.prototype, "allowRetakeAfterPass", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'question_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Quiz.prototype, "questionCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'total_points', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Quiz.prototype, "totalPoints", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'attempt_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Quiz.prototype, "attemptCount", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'avg_score_percent', type: 'decimal', precision: 5, scale: 2, nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "avgScorePercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'pass_rate_percent', type: 'decimal', precision: 5, scale: 2, nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "passRatePercent", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cached_most_missed_question_id', type: 'uuid', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "cachedMostMissedQuestionId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'cached_stats_last_recomputed_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], Quiz.prototype, "cachedStatsLastRecomputedAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'created_by', type: 'uuid' }),
    __metadata("design:type", String)
], Quiz.prototype, "createdBy", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Quiz.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at', type: 'timestamptz' }),
    __metadata("design:type", Date)
], Quiz.prototype, "updatedAt", void 0);
exports.Quiz = Quiz = __decorate([
    (0, typeorm_1.Entity)({ name: 'quizzes' })
], Quiz);
//# sourceMappingURL=quiz.entity.js.map