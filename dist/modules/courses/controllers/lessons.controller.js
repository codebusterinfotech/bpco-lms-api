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
exports.LessonsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const course_access_guard_1 = require("../../../common/guards/course-access.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const course_access_decorator_1 = require("../../../common/decorators/course-access.decorator");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const lessons_service_1 = require("../services/lessons.service");
const lesson_dto_1 = require("../dto/lesson.dto");
let LessonsController = class LessonsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    create(moduleId, dto, user) {
        return this.svc.create(moduleId, dto, { sub: user.sub, roles: user.roles });
    }
    reorder(moduleId, dto) {
        return this.svc.reorder(moduleId, dto);
    }
    get(lessonId) {
        return this.svc.get(lessonId);
    }
    update(lessonId, dto) {
        return this.svc.update(lessonId, dto);
    }
    async remove(lessonId, force) {
        await this.svc.remove(lessonId, force === 'true');
    }
    listDeleted(courseId) {
        return this.svc.listDeleted(courseId);
    }
    async restore(lessonId) {
        await this.svc.restore(lessonId);
    }
    move(lessonId, dto) {
        return this.svc.move(lessonId, dto);
    }
};
exports.LessonsController = LessonsController;
__decorate([
    (0, common_1.Post)('modules/:id/lessons'),
    (0, common_1.HttpCode)(201),
    (0, course_access_decorator_1.CourseAccess)({ source: 'module', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Create a lesson' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_dto_1.CreateLessonDto, Object]),
    __metadata("design:returntype", void 0)
], LessonsController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)('modules/:id/lessons/reorder'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'module', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Reorder lessons within a module' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_dto_1.ReorderLessonsDto]),
    __metadata("design:returntype", void 0)
], LessonsController.prototype, "reorder", null);
__decorate([
    (0, common_1.Get)('lessons/:id'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Lesson detail with content' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonsController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)('lessons/:id'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Update lesson-level fields' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_dto_1.UpdateLessonDto]),
    __metadata("design:returntype", void 0)
], LessonsController.prototype, "update", null);
__decorate([
    (0, common_1.Delete)('lessons/:id'),
    (0, common_1.HttpCode)(204),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({
        summary: 'Soft-delete a lesson. It disappears from the course but can be restored until the ' +
            "tenant's bunny_video_delete_after_days window lapses, at which point its video is " +
            'permanently deleted from Bunny. ?force=true is still required when learners have progress.',
    }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Query)('force')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], LessonsController.prototype, "remove", null);
__decorate([
    (0, common_1.Get)('courses/:courseId/lessons/deleted'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'course', param: 'courseId' }),
    (0, swagger_1.ApiOperation)({ summary: 'Deleted lessons still inside the retention window' }),
    __param(0, (0, common_1.Param)('courseId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LessonsController.prototype, "listDeleted", null);
__decorate([
    (0, common_1.Post)('lessons/:id/restore'),
    (0, common_1.HttpCode)(204),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({
        summary: 'Restore a soft-deleted lesson. Refused once its Bunny video has been purged.',
    }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], LessonsController.prototype, "restore", null);
__decorate([
    (0, common_1.Patch)('lessons/:id/move'),
    (0, course_access_decorator_1.CourseAccess)({ source: 'lesson', param: 'id' }),
    (0, swagger_1.ApiOperation)({ summary: 'Move a lesson to another module (same course)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, lesson_dto_1.MoveLessonDto]),
    __metadata("design:returntype", void 0)
], LessonsController.prototype, "move", null);
exports.LessonsController = LessonsController = __decorate([
    (0, swagger_1.ApiTags)('lessons'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard, course_access_guard_1.CourseAccessGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    __metadata("design:paramtypes", [lessons_service_1.LessonsService])
], LessonsController);
//# sourceMappingURL=lessons.controller.js.map