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
exports.QuizAnalyticsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const quiz_analytics_service_1 = require("./quiz-analytics.service");
let QuizAnalyticsController = class QuizAnalyticsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    courseAnalytics(courseId, u) {
        return this.svc.courseAnalytics(courseId, u);
    }
    progressAnalytics(courseId, range, u) {
        return this.svc.progressAnalytics(courseId, String(range ?? '30'), u);
    }
    quizAttempts(quizId, q, u) {
        return this.svc.quizAttempts(quizId, q, u);
    }
    attemptDetail(attemptId, u) {
        return this.svc.attemptDetail(attemptId, u);
    }
};
exports.QuizAnalyticsController = QuizAnalyticsController;
__decorate([
    (0, common_1.Get)('courses/:courseId/quiz-analytics'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    (0, swagger_1.ApiOperation)({ summary: 'Aggregate quiz analytics across a course' }),
    __param(0, (0, common_1.Param)('courseId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizAnalyticsController.prototype, "courseAnalytics", null);
__decorate([
    (0, common_1.Get)('courses/:courseId/progress-analytics'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    (0, swagger_1.ApiOperation)({ summary: 'Enrolment trend for a range (7, 30, 90, all) and the completion mix of a course (LF16)' }),
    __param(0, (0, common_1.Param)('courseId')),
    __param(1, (0, common_1.Query)('range')),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], QuizAnalyticsController.prototype, "progressAnalytics", null);
__decorate([
    (0, common_1.Get)('quizzes/:quizId/attempts'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    (0, swagger_1.ApiOperation)({ summary: 'All submitted attempts for a quiz' }),
    __param(0, (0, common_1.Param)('quizId')),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], QuizAnalyticsController.prototype, "quizAttempts", null);
__decorate([
    (0, common_1.Get)('attempts/:attemptId'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    (0, swagger_1.ApiOperation)({ summary: 'Single attempt detail with per-question responses' }),
    __param(0, (0, common_1.Param)('attemptId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], QuizAnalyticsController.prototype, "attemptDetail", null);
exports.QuizAnalyticsController = QuizAnalyticsController = __decorate([
    (0, swagger_1.ApiTags)('admin-quiz-analytics'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    __metadata("design:paramtypes", [quiz_analytics_service_1.QuizAnalyticsService])
], QuizAnalyticsController);
//# sourceMappingURL=quiz-analytics.controller.js.map