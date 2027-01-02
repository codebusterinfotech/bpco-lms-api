"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScopeService = void 0;
const common_1 = require("@nestjs/common");
let ScopeService = class ScopeService {
    async resolve(m, user, opts = {}) {
        const roles = user.roles ?? [];
        const isAdmin = roles.includes('tenant_admin');
        const isManager = roles.includes('manager');
        const isInstructor = roles.includes('instructor');
        if (opts.adminOnly) {
            if (!isAdmin)
                throw this.forbidden();
            return { role: 'tenant_admin', scope: 'tenant', scopeOwnerId: null, resolvedUserIds: null, resolvedCourseIds: null };
        }
        if (opts.prefer === 'manager') {
            if (!isManager)
                throw this.forbidden();
            return {
                role: 'manager',
                scope: 'manager_team',
                scopeOwnerId: user.sub,
                resolvedUserIds: await this.directReports(m, user.sub),
                resolvedCourseIds: null,
            };
        }
        if (isAdmin) {
            return { role: 'tenant_admin', scope: 'tenant', scopeOwnerId: null, resolvedUserIds: null, resolvedCourseIds: null };
        }
        if (isManager) {
            return {
                role: 'manager',
                scope: 'manager_team',
                scopeOwnerId: user.sub,
                resolvedUserIds: await this.directReports(m, user.sub),
                resolvedCourseIds: null,
            };
        }
        if (isInstructor && opts.allowInstructor) {
            return {
                role: 'instructor',
                scope: 'instructor_courses',
                scopeOwnerId: user.sub,
                resolvedUserIds: null,
                resolvedCourseIds: await this.instructorCourses(m, user.sub),
            };
        }
        throw this.forbidden();
    }
    async directReports(m, managerId) {
        const rows = await m.query(`SELECT id FROM users WHERE manager_id = $1 AND deleted_at IS NULL`, [managerId]);
        return rows.map((r) => r.id);
    }
    async instructorCourses(m, userId) {
        const rows = await m.query(`SELECT id FROM courses WHERE owner_id = $1
       UNION
       SELECT course_id AS id FROM course_collaborators WHERE user_id = $1`, [userId]);
        return rows.map((r) => r.id);
    }
    async assertManagerCanSeeUser(m, managerId, userId) {
        const rows = await m.query(`SELECT 1 FROM users WHERE id = $1 AND manager_id = $2 AND deleted_at IS NULL`, [userId, managerId]);
        return rows.length > 0;
    }
    forbidden() {
        return new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'You do not have access to this resource.' } });
    }
};
exports.ScopeService = ScopeService;
exports.ScopeService = ScopeService = __decorate([
    (0, common_1.Injectable)()
], ScopeService);
//# sourceMappingURL=scope.service.js.map