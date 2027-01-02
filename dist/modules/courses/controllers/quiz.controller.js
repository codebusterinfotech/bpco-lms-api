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
exports.QuizController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const course_access_guard_1 = require("../../../common/guards/course-access.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const course_access_decorator_1 = require("../../../common/decorators/course-access.decorator");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const quiz_service_1 = require("../services/quiz.service");
const quiz_dto_1 = require("../dto/quiz.dto");
let QuizController = class QuizController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    getForLesson(id, user) {
        return this.svc.getOrCreateForLesson(id, user.sub);
    }
    updateConfig(quizId, dto) {
        return this.svc.updateConfig(quizId, dto);
    }
    applyToCourse(quizId) {
        return this.svc.applyToCourse(quizId);
    }
    addQuestion(quizId, dto, user) {
        return this.svc.addQuestion(quizId, dto, user.sub);
    }
    reorderQuestions(quizId, dto) {
        return this.svc.reorderQuestions(quizId, Array.isArray(dto.order) ? dto.order : []);
    }
    updateQuestion(quizId, questionId, dto) {
        return this.svc.updateQuestion(quizId, questionId, dto);
    }
    deleteQuestion(quizId, questionId) {
        return this.svc.deleteQuestion(quizId, questionId);
    }
};
exports.QuizController = QuizController;
__decorate([
    (0, common_1.Get)('lessons/:id/quiz'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Get (or create) the quiz for a quiz lesson, with questions' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "getForLesson", null);
__decorate([
    (0, common_1.Patch)('quizzes/:quizId'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'quiz', param: 'quizId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update quiz configuration' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, quiz_dto_1.UpdateQuizDto]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "updateConfig", null);
__decorate([
    (0, common_1.Post)('quizzes/:quizId/apply-to-course'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'quiz', param: 'quizId' }),
    (0, swagger_1.ApiOperation)({ summary: "Copy this quiz's settings to every other quiz in its course (OP160)" }),
    __param(0, (0, common_1.Param)('quizId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "applyToCourse", null);
__decorate([
    (0, common_1.Post)('quizzes/:quizId/questions'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'quiz', param: 'quizId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Add a question (with options) to a quiz' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, quiz_dto_1.UpsertQuestionDto, Object]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "addQuestion", null);
__decorate([
    (0, common_1.Patch)('quizzes/:quizId/questions/reorder'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'quiz', param: 'quizId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Reorder quiz questions' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, quiz_dto_1.ReorderQuestionsDto]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "reorderQuestions", null);
__decorate([
    (0, common_1.Patch)('quizzes/:quizId/questions/:questionId'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'quiz', param: 'quizId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update a question (with options)' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, common_1.Param)('questionId')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, quiz_dto_1.UpsertQuestionDto]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "updateQuestion", null);
__decorate([
    (0, common_1.Delete)('quizzes/:quizId/questions/:questionId'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'quiz', param: 'quizId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Delete a question' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, common_1.Param)('questionId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], QuizController.prototype, "deleteQuestion", null);
exports.QuizController = QuizController = __decorate([
    (0, swagger_1.ApiTags)('quiz'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard, course_access_guard_1.CourseAccessGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    __metadata("design:paramtypes", [quiz_service_1.QuizService])
], QuizController);
//# sourceMappingURL=quiz.controller.js.map