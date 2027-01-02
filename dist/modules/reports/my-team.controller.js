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
exports.MyTeamController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const my_team_service_1 = require("./my-team.service");
const manager_enrol_dto_1 = require("./dto/manager-enrol.dto");
let MyTeamController = class MyTeamController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    dashboard(u) {
        return this.svc.dashboard(u);
    }
    directReports(u, q) {
        return this.svc.directReports(u, q);
    }
    roster(u, q) {
        return this.svc.roster(u, q);
    }
    enrolCourses(u, q) {
        return this.svc.enrolCourses(u, q);
    }
    enrolTeamDryRun(u, body) {
        return this.svc.enrolTeamDryRun(u, body);
    }
    enrolTeam(u, body, idempotencyKey) {
        return this.svc.enrolTeam(u, body, idempotencyKey);
    }
};
exports.MyTeamController = MyTeamController;
__decorate([
    (0, common_1.Get)('my-team/dashboard'),
    (0, swagger_1.ApiOperation)({ summary: 'Manager dashboard aggregates' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], MyTeamController.prototype, "dashboard", null);
__decorate([
    (0, common_1.Get)('my-team/direct-reports'),
    (0, swagger_1.ApiOperation)({ summary: 'Direct-reports picker for the enrol wizard' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], MyTeamController.prototype, "directReports", null);
__decorate([
    (0, common_1.Get)('my-team'),
    (0, swagger_1.ApiOperation)({ summary: 'Manager team roster' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], MyTeamController.prototype, "roster", null);
__decorate([
    (0, common_1.Get)('enrol/courses'),
    (0, swagger_1.ApiOperation)({ summary: 'Published-course picker for manager enrolment' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], MyTeamController.prototype, "enrolCourses", null);
__decorate([
    (0, common_1.Post)('enrol/team/dry-run'),
    (0, swagger_1.ApiOperation)({ summary: 'Preview a manager enrolment (wizard review)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, manager_enrol_dto_1.ManagerEnrolDto]),
    __metadata("design:returntype", void 0)
], MyTeamController.prototype, "enrolTeamDryRun", null);
__decorate([
    (0, common_1.Post)('enrol/team'),
    (0, swagger_1.ApiOperation)({ summary: 'Commit a manager enrolment (source_type=manager)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, manager_enrol_dto_1.ManagerEnrolDto, String]),
    __metadata("design:returntype", void 0)
], MyTeamController.prototype, "enrolTeam", null);
exports.MyTeamController = MyTeamController = __decorate([
    (0, swagger_1.ApiTags)('my-team'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'manager'),
    __metadata("design:paramtypes", [my_team_service_1.MyTeamService])
], MyTeamController);
//# sourceMappingURL=my-team.controller.js.map