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
exports.UserDetailController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const user_detail_service_1 = require("./user-detail.service");
let UserDetailController = class UserDetailController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    profile(userId, u) {
        return this.svc.profile(userId, u);
    }
    enrolments(userId, u, q) {
        return this.svc.enrolments(userId, u, q);
    }
    quizHistory(userId, u, q) {
        return this.svc.quizHistory(userId, u, q);
    }
    activity(userId, u, q) {
        return this.svc.activity(userId, u, q);
    }
};
exports.UserDetailController = UserDetailController;
__decorate([
    (0, common_1.Get)(':userId'),
    (0, swagger_1.ApiOperation)({ summary: 'User header profile (scope-enforced; 404 off-scope)' }),
    __param(0, (0, common_1.Param)('userId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], UserDetailController.prototype, "profile", null);
__decorate([
    (0, common_1.Get)(':userId/enrolments'),
    (0, swagger_1.ApiOperation)({ summary: "A user's cross-course enrolments" }),
    __param(0, (0, common_1.Param)('userId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], UserDetailController.prototype, "enrolments", null);
__decorate([
    (0, common_1.Get)(':userId/quiz-history'),
    (0, swagger_1.ApiOperation)({ summary: "A user's cross-course quiz attempts" }),
    __param(0, (0, common_1.Param)('userId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], UserDetailController.prototype, "quizHistory", null);
__decorate([
    (0, common_1.Get)(':userId/activity'),
    (0, swagger_1.ApiOperation)({ summary: "A user's session + lesson activity" }),
    __param(0, (0, common_1.Param)('userId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], UserDetailController.prototype, "activity", null);
exports.UserDetailController = UserDetailController = __decorate([
    (0, swagger_1.ApiTags)('user-detail'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin/users'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'manager'),
    __metadata("design:paramtypes", [user_detail_service_1.UserDetailService])
], UserDetailController);
//# sourceMappingURL=user-detail.controller.js.map