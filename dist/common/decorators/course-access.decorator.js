"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CurrentCourseRole = exports.CourseAccess = exports.COURSE_ACCESS_KEY = void 0;
const common_1 = require("@nestjs/common");
exports.COURSE_ACCESS_KEY = 'course_access';
const CourseAccess = (config = {}) => (0, common_1.SetMetadata)(exports.COURSE_ACCESS_KEY, {
    source: config.source ?? 'course',
    param: config.param ?? 'id',
    ownerOnly: config.ownerOnly ?? false,
});
exports.CourseAccess = CourseAccess;
exports.CurrentCourseRole = (0, common_1.createParamDecorator)((_data, ctx) => ctx.switchToHttp().getRequest().courseRole);
//# sourceMappingURL=course-access.decorator.js.map