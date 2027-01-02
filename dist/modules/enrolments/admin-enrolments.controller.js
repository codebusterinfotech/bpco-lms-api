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
exports.AdminEnrolmentsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const admin_enrolments_service_1 = require("./admin-enrolments.service");
const due_date_dto_1 = require("./dto/due-date.dto");
const enrolment_actions_dto_1 = require("./dto/enrolment-actions.dto");
let AdminEnrolmentsController = class AdminEnrolmentsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    assign(body, u, key) {
        return this.svc.assign(body, u, key);
    }
    dryRun(body) {
        return this.svc.dryRun(body);
    }
    list(courseId, q, u) {
        return this.svc.listForCourse(courseId, q, u);
    }
    intents(courseId, q, u) {
        return this.svc.listIntents(courseId, q, u);
    }
    bulkDueDate(body) {
        return this.svc.bulkDueDate(body);
    }
    detail(enrolmentId, u) {
        return this.svc.detail(enrolmentId, u);
    }
    dueDate(enrolmentId, body) {
        return this.svc.updateDueDate(enrolmentId, body);
    }
    cancel(enrolmentId, body, u) {
        return this.svc.cancel(enrolmentId, { reason: body.reason ?? undefined }, u);
    }
    remind(enrolmentId, u) {
        return this.svc.remind(enrolmentId, u);
    }
    extraAttempt(enrolmentId, quizId, u) {
        return this.svc.giveExtraAttempt(enrolmentId, quizId, u);
    }
    reEnrol(enrolmentId, body, u) {
        return this.svc.reEnrol(enrolmentId, body, u);
    }
};
exports.AdminEnrolmentsController = AdminEnrolmentsController;
__decorate([
    (0, common_1.Post)('enrolments'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Assign a course to users / departments / cohorts' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __param(2, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [enrolment_actions_dto_1.AssignEnrolmentDto, Object, String]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "assign", null);
__decorate([
    (0, common_1.Post)('enrolments/dry-run'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Preview an assignment without committing' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [enrolment_actions_dto_1.AssignEnrolmentDto]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "dryRun", null);
__decorate([
    (0, common_1.Get)('courses/:courseId/enrolments'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    (0, swagger_1.ApiOperation)({ summary: 'List enrolments for a course' }),
    __param(0, (0, common_1.Param)('courseId')),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)('courses/:courseId/enrolment-intents'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Audit list of assignment intents for a course' }),
    __param(0, (0, common_1.Param)('courseId')),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "intents", null);
__decorate([
    (0, common_1.Patch)('enrolments/bulk-due-date'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Bulk-update due dates' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [due_date_dto_1.BulkDueDateDto]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "bulkDueDate", null);
__decorate([
    (0, common_1.Get)('enrolments/:enrolmentId'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor', 'learner'),
    (0, swagger_1.ApiOperation)({ summary: 'Single enrolment detail with progress breakdown' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "detail", null);
__decorate([
    (0, common_1.Patch)('enrolments/:enrolmentId/due-date'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Update a single enrolment due date' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, due_date_dto_1.UpdateDueDateDto]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "dueDate", null);
__decorate([
    (0, common_1.Post)('enrolments/:enrolmentId/cancel'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Cancel an active enrolment' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, enrolment_actions_dto_1.CancelEnrolmentDto, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "cancel", null);
__decorate([
    (0, common_1.Post)('enrolments/:enrolmentId/remind'),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    (0, swagger_1.ApiOperation)({ summary: 'Send the learner an in-app course reminder (once per 24 hours) (LF17)' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "remind", null);
__decorate([
    (0, common_1.Post)('enrolments/:enrolmentId/quizzes/:quizId/extra-attempt'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Give the learner one more attempt at a quiz whose attempts are all used (OP160)' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Param)('quizId')),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "extraAttempt", null);
__decorate([
    (0, common_1.Post)('enrolments/:enrolmentId/re-enrol'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Re-enrol a user in the same course' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, enrolment_actions_dto_1.ReEnrolDto, Object]),
    __metadata("design:returntype", void 0)
], AdminEnrolmentsController.prototype, "reEnrol", null);
exports.AdminEnrolmentsController = AdminEnrolmentsController = __decorate([
    (0, swagger_1.ApiTags)('admin-enrolments'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    __metadata("design:paramtypes", [admin_enrolments_service_1.AdminEnrolmentsService])
], AdminEnrolmentsController);
//# sourceMappingURL=admin-enrolments.controller.js.map