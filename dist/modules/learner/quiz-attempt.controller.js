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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizAttemptController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const quiz_attempt_service_1 = require("./quiz-attempt.service");
const learner_progress_dto_1 = require("./dto/learner-progress.dto");
let QuizAttemptController = class QuizAttemptController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    start(quizId, u) {
        return this.svc.start(quizId, u.sub);
    }
    get(attemptId, u) {
        return this.svc.get(attemptId, u.sub);
    }
    async answers(attemptId, body, u) {
        await this.svc.saveAnswers(attemptId, u.sub, body.answers);
    }
    flag(attemptId, body, u) {
        return this.svc.flag(attemptId, u.sub, body.question_id, body.flagged);
    }
    submit(attemptId, u) {
        return this.svc.submit(attemptId, u.sub);
    }
    list(quizId, u) {
        return this.svc.list(quizId, u.sub);
    }
};
exports.QuizAttemptController = QuizAttemptController;
__decorate([
    (0, common_1.Post)('quizzes/:quizId/attempts'),
    (0, common_1.HttpCode)(201),
    (0, swagger_1.ApiOperation)({ summary: 'Start a quiz attempt' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizAttemptController.prototype, "start", null);
__decorate([
    (0, common_1.Get)('attempts/:attemptId'),
    (0, swagger_1.ApiOperation)({ summary: 'Get an attempt (resume state or graded result)' }),
    __param(0, (0, common_1.Param)('attemptId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizAttemptController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)('attempts/:attemptId/answers'),
    (0, common_1.HttpCode)(204),
    (0, swagger_1.ApiOperation)({ summary: 'Save answers during an in-progress attempt' }),
    __param(0, (0, common_1.Param)('attemptId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, learner_progress_dto_1.SaveAnswersDto, Object]),
    __metadata("design:returntype", Promise)
], QuizAttemptController.prototype, "answers", null);
__decorate([
    (0, common_1.Patch)('attempts/:attemptId/flag'),
    (0, swagger_1.ApiOperation)({ summary: 'Toggle flagged-for-review on a question' }),
    __param(0, (0, common_1.Param)('attemptId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, learner_progress_dto_1.FlagQuestionDto, Object]),
    __metadata("design:returntype", void 0)
], QuizAttemptController.prototype, "flag", null);
__decorate([
    (0, common_1.Post)('attempts/:attemptId/submit'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Submit an attempt for scoring' }),
    __param(0, (0, common_1.Param)('attemptId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizAttemptController.prototype, "submit", null);
__decorate([
    (0, common_1.Get)('quizzes/:quizId/attempts'),
    (0, swagger_1.ApiOperation)({ summary: "The learner's attempt history for a quiz" }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizAttemptController.prototype, "list", null);
exports.QuizAttemptController = QuizAttemptController = __decorate([
    (0, swagger_1.ApiTags)('learner'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('learner'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:paramtypes", [quiz_attempt_service_1.QuizAttemptService])
], QuizAttemptController);
//# sourceMappingURL=quiz-attempt.controller.js.map