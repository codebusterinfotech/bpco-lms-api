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
exports.CourseAccessGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const course_access_decorator_1 = require("../decorators/course-access.decorator");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const SOURCE_SQL = {
    course: 'SELECT id AS course_id FROM courses WHERE id = $1',
    module: 'SELECT course_id FROM modules WHERE id = $1',
    lesson: 'SELECT course_id FROM lessons WHERE id = $1',
    quiz: 'SELECT course_id FROM quizzes WHERE id = $1',
};
let CourseAccessGuard = class CourseAccessGuard {
    reflector;
    tenantDb;
    constructor(reflector, tenantDb) {
        this.reflector = reflector;
        this.tenantDb = tenantDb;
    }
    async canActivate(ctx) {
        const meta = this.reflector.getAllAndOverride(course_access_decorator_1.COURSE_ACCESS_KEY, [ctx.getHandler(), ctx.getClass()]);
        if (!meta)
            return true;
        const req = ctx.switchToHttp().getRequest();
        const user = req.user;
        if (!user)
            throw new common_1.ForbiddenException();
        const paramValue = req.params?.[meta.param];
        if (!paramValue)
            throw new common_1.NotFoundException();
        const { courseId, role } = await this.tenantDb.runInTenant(async (m) => this.resolveAndAuthorize(m, meta.source, paramValue, user));
        if (meta.ownerOnly && role === 'collaborator')
            throw new common_1.ForbiddenException({
                error: { code: 'course_owner_only', message: 'Only the course owner or a workspace admin can do this.' },
            });
        req.courseId = courseId;
        req.courseRole = role;
        return true;
    }
    async resolveAndAuthorize(m, source, paramValue, user) {
        const rows = await m.query(SOURCE_SQL[source], [paramValue]);
        if (rows.length === 0)
            throw new common_1.NotFoundException();
        const courseId = rows[0].course_id;
        const roles = user.roles ?? [];
        if (roles.includes('tenant_admin'))
            return { courseId, role: 'admin' };
        if (roles.includes('instructor')) {
            const owned = await m.query(`SELECT id FROM courses WHERE id = $1 AND owner_id = $2`, [courseId, user.sub]);
            if (owned.length > 0)
                return { courseId, role: 'owner' };
            const collab = await m.query(`SELECT id FROM course_collaborators WHERE course_id = $1 AND user_id = $2`, [courseId, user.sub]);
            if (collab.length > 0)
                return { courseId, role: 'collaborator' };
        }
        throw new common_1.ForbiddenException();
    }
};
exports.CourseAccessGuard = CourseAccessGuard;
exports.CourseAccessGuard = CourseAccessGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.Reflector,
        tenant_data_source_factory_1.TenantDataSourceService])
], CourseAccessGuard);
//# sourceMappingURL=course-access.guard.js.map