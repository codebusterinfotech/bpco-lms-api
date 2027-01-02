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
exports.CoursesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const course_access_guard_1 = require("../../../common/guards/course-access.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const course_access_decorator_1 = require("../../../common/decorators/course-access.decorator");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const audience_sync_service_1 = require("../../enrolments/audience-sync.service");
const courses_service_1 = require("../services/courses.service");
const course_dto_1 = require("../dto/course.dto");
let CoursesController = class CoursesController {
    svc;
    audience;
    constructor(svc, audience) {
        this.svc = svc;
        this.audience = audience;
    }
    list(query, user) {
        return this.svc.list(query, { sub: user.sub, roles: user.roles });
    }
    create(dto, user) {
        return this.svc.create(dto, { sub: user.sub, roles: user.roles });
    }
    reorderCourses(dto, user) {
        return this.svc.reorderCourses(dto.order, { sub: user.sub, roles: user.roles });
    }
    listDeleted() {
        return this.svc.listDeleted();
    }
    get(id) {
        return this.svc.get(id);
    }
    audienceHistory(id) {
        return this.audience.history(id);
    }
    tree(id) {
        return this.svc.tree(id);
    }
    update(id, dto, role) {
        return this.svc.update(id, dto, role);
    }
    publish(id) {
        return this.svc.publish(id);
    }
    publishReadiness(id) {
        return this.svc.publishReadiness(id);
    }
    archive(id, dto) {
        return this.svc.archive(id, dto);
    }
    unarchive(id) {
        return this.svc.unarchive(id);
    }
    destructiveImpact(id, dto) {
        return this.svc.destructiveImpact(id, dto);
    }
    reassignOwner(id, dto) {
        return this.svc.reassignOwner(id, dto);
    }
    listCollaborators(id) {
        return this.svc.listCollaborators(id);
    }
    addCollaborator(id, dto, user) {
        return this.svc.addCollaborator(id, dto, { sub: user.sub, roles: user.roles });
    }
    async remove(courseId, user, force, confirm) {
        if (confirm !== 'delete') {
            throw new common_1.BadRequestException({
                error: { code: 'delete_not_confirmed', message: 'Type delete to confirm deleting this course.' },
            });
        }
        await this.svc.remove(courseId, force === 'true', user.sub);
    }
    async removeCollaborator(id, userId) {
        await this.svc.removeCollaborator(id, userId);
    }
};
exports.CoursesController = CoursesController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'List courses visible to the current user' }),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [course_dto_1.CourseListQueryDto, Object]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(201),
    (0, swagger_1.ApiOperation)({ summary: 'Create a draft course' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [course_dto_1.CreateCourseDto, Object]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)('reorder'),
    (0, swagger_1.ApiOperation)({ summary: 'Set the manual course order (drag-to-reorder)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [course_dto_1.ReorderCoursesDto, Object]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "reorderCourses", null);
__decorate([
    (0, common_1.Get)('deleted'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, swagger_1.ApiOperation)({ summary: 'Courses deleted but still inside the retention window' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "listDeleted", null);
__decorate([
    (0, common_1.Get)(':id'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Course detail' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "get", null);
__decorate([
    (0, common_1.Get)(':id/audience-history'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'SW62: who changed the audience ticks and when, and who got or lost the course by it' }),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "audienceHistory", null);
__decorate([
    (0, common_1.Get)(':id/tree'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Course module/lesson tree for the builder' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "tree", null);
__decorate([
    (0, common_1.Patch)(':id'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Update course fields (autosave)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, course_access_decorator_1.CurrentCourseRole)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, course_dto_1.UpdateCourseDto, String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "update", null);
__decorate([
    (0, common_1.Post)(':id/publish'),
    (0, common_1.HttpCode)(200),
    (0, course_access_decorator_1.CourseAccess)({ ownerOnly: true }),
    (0, swagger_1.ApiOperation)({ summary: 'Publish a draft course' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "publish", null);
__decorate([
    (0, common_1.Get)(':id/publish-readiness'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Diagnostic: run publish gates without transitioning' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "publishReadiness", null);
__decorate([
    (0, common_1.Post)(':id/archive'),
    (0, common_1.HttpCode)(200),
    (0, course_access_decorator_1.CourseAccess)({ ownerOnly: true }),
    (0, swagger_1.ApiOperation)({ summary: 'Archive a course' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, course_dto_1.ArchiveCourseDto]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "archive", null);
__decorate([
    (0, common_1.Post)(':id/unarchive'),
    (0, common_1.HttpCode)(200),
    (0, course_access_decorator_1.CourseAccess)({ ownerOnly: true }),
    (0, swagger_1.ApiOperation)({ summary: 'Unarchive a course: Published again, or Draft if it was never published' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "unarchive", null);
__decorate([
    (0, common_1.Post)(':id/destructive-impact'),
    (0, common_1.HttpCode)(200),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Dry-run impact count for a destructive edit' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, course_dto_1.DestructiveImpactDto]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "destructiveImpact", null);
__decorate([
    (0, common_1.Patch)(':id/owner'),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Reassign course owner (Tenant Admin only)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, course_dto_1.ReassignOwnerDto]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "reassignOwner", null);
__decorate([
    (0, common_1.Get)(':id/collaborators'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'List course collaborators' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "listCollaborators", null);
__decorate([
    (0, common_1.Post)(':id/collaborators'),
    (0, common_1.HttpCode)(201),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Add a collaborator (Tenant Admin only)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, course_dto_1.AddCollaboratorDto, Object]),
    __metadata("design:returntype", void 0)
], CoursesController.prototype, "addCollaborator", null);
__decorate([
    (0, common_1.Delete)(':id'),
    (0, common_1.HttpCode)(204),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({
        summary: 'Soft-delete a course with its modules and lessons (LF35). The admin must type "delete": ' +
            '?confirm=delete is required. ?force=true is also required when learners are enrolled. ' +
            'Admins cannot restore it; after the retention days its videos and files are removed.',
    }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __param(2, (0, common_1.Query)('force')),
    __param(3, (0, common_1.Query)('confirm')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, String, String]),
    __metadata("design:returntype", Promise)
], CoursesController.prototype, "remove", null);
__decorate([
    (0, common_1.Delete)(':id/collaborators/:userId'),
    (0, common_1.HttpCode)(204),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    (0, course_access_decorator_1.CourseAccess)(),
    (0, swagger_1.ApiOperation)({ summary: 'Remove a collaborator (Tenant Admin only)' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Param)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], CoursesController.prototype, "removeCollaborator", null);
exports.CoursesController = CoursesController = __decorate([
    (0, swagger_1.ApiTags)('courses'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin/courses'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard, course_access_guard_1.CourseAccessGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'instructor'),
    __metadata("design:paramtypes", [courses_service_1.CoursesService,
        audience_sync_service_1.AudienceSyncService])
], CoursesController);
//# sourceMappingURL=courses.controller.js.map