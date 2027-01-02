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
exports.ModulesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const course_access_guard_1 = require("../../../common/guards/course-access.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const course_access_decorator_1 = require("../../../common/decorators/course-access.decorator");
const modules_service_1 = require("../services/modules.service");
const module_dto_1 = require("../dto/module.dto");
let ModulesController = class ModulesController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    create(courseId, dto) {
        return this.svc.create(courseId, dto);
    }
    reorder(courseId, dto) {
        return this.svc.reorder(courseId, dto);
    }
    update(moduleId, dto) {
        return this.svc.update(moduleId, dto);
    }
    async remove(moduleId) {
        await this.svc.remove(moduleId);
    }
    listDeleted(courseId) {
        return this.svc.listDeleted(courseId);
    }
    async restore(moduleId) {
        await this.svc.restore(moduleId);
    }
};
exports.ModulesController = ModulesController;
__decorate([
    (0, common_1.Post)('courses/:id/modules'),
    (0, common_1.HttpCode)(201),
    (0, course_access_decorator_1.CourseAccess)({ source: 'course', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Create a module' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, module_dto_1.CreateModuleDto]),
    __metadata("design:returntype", void 0)
], ModulesController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)('courses/:id/modules/reorder'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'course', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Reorder modules (full ordered set)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, module_dto_1.ReorderModulesDto]),
    __metadata("design:returntype", void 0)
], ModulesController.prototype, "reorder", null);
__decorate([
    (0, common_1.Patch)('modules/:id'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'module', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update a module' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, module_dto_1.UpdateModuleDto]),
    __metadata("design:returntype", void 0)
], ModulesController.prototype, "update", null);
__decorate([
    (0, common_1.Delete)('modules/:id'),
    (0, common_1.HttpCode)(204),
    (0, course_access_decorator_1.CourseAccess)({ source: 'module', param: 'id' }),
    (0, swagger_1.ApiOperation)({
        summary: 'Soft-delete a module and its lessons. Restorable until the retention window ' +
            'lapses, at which point their Bunny videos are permanently deleted.',
    }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ModulesController.prototype, "remove", null);
__decorate([
    (0, common_1.Get)('courses/:courseId/modules/deleted'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'course', param: 'courseId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Deleted modules still inside the retention window' }),
    __param(0, (0, common_1.Param)('courseId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], ModulesController.prototype, "listDeleted", null);
__decorate([
    (0, common_1.Post)('modules/:id/restore'),
    (0, common_1.HttpCode)(204),
    (0, course_access_decorator_1.CourseAccess)({ source: 'module', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Restore a soft-deleted module and the lessons deleted with it' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ModulesController.prototype, "restore", null);
exports.ModulesController = ModulesController = __decorate([
    (0, swagger_1.ApiTags)('modules'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard, course_access_guard_1.CourseAccessGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    __metadata("design:paramtypes", [modules_service_1.ModulesService])
], ModulesController);
//# sourceMappingURL=modules.controller.js.map