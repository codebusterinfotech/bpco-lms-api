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
exports.LearnerRuntimeController = void 0;
const common_1 = require("@nestjs/common");
const public_decorator_1 = require("../../common/decorators/public.decorator");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const learner_runtime_service_1 = require("./learner-runtime.service");
const learner_progress_dto_1 = require("./dto/learner-progress.dto");
const team_dto_1 = require("./dto/team.dto");
const team_service_1 = require("./team.service");
let LearnerRuntimeController = class LearnerRuntimeController {
    svc;
    teamSvc;
    constructor(svc, teamSvc) {
        this.svc = svc;
        this.teamSvc = teamSvc;
    }
    home(u, c, d, r, co) {
        const cap = (v, def) => Math.min(10, Math.max(1, v ? parseInt(v, 10) || def : def));
        return this.svc.home(u.sub, {
            continue: cap(c, 5), due_soon: cap(d, 5), recently_enrolled: cap(r, 5), completed: cap(co, 5),
        });
    }
    async nav(u) {
        const [nav, show_team] = await Promise.all([this.svc.nav(u.sub), this.teamSvc.hasTeam(u.sub)]);
        return { ...nav, show_team };
    }
    team(u, q) {
        return this.teamSvc.list(u.sub, q);
    }
    teamCourses(u) {
        return this.teamSvc.courses(u.sub);
    }
    teamCoursesCsv(u) {
        return this.teamSvc.coursesCsv(u.sub);
    }
    teamPeopleCsv(u, q) {
        return this.teamSvc.peopleCsv(u.sub, q);
    }
    teamMemberCourses(userId, u) {
        return this.teamSvc.memberCourses(u.sub, userId);
    }
    myCourses(u, q) {
        return this.svc.myCourses(u.sub, q);
    }
    courseDetail(enrolmentId, u) {
        return this.svc.courseDetail(enrolmentId, u.sub);
    }
    lesson(enrolmentId, lessonId, u) {
        return this.svc.lessonDetail(enrolmentId, lessonId, u.sub);
    }
    complete(enrolmentId, lessonId, u) {
        return this.svc.complete(enrolmentId, lessonId, u.sub);
    }
    async position(enrolmentId, lessonId, body, u) {
        return this.svc.position(enrolmentId, lessonId, u.sub, body);
    }
    async linkClick(token, res) {
        res.redirect(302, await this.svc.linkClick(token));
    }
    completionSummary(enrolmentId, u) {
        return this.svc.completionSummary(enrolmentId, u.sub);
    }
    certificate(_enrolmentId) {
        this.svc.certificate();
    }
};
exports.LearnerRuntimeController = LearnerRuntimeController;
__decorate([
    (0, common_1.Get)('home'),
    (0, swagger_1.ApiOperation)({ summary: 'Learner home dashboard' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)('continue_limit')),
    __param(2, (0, common_1.Query)('due_soon_limit')),
    __param(3, (0, common_1.Query)('recently_enrolled_limit')),
    __param(4, (0, common_1.Query)('completed_limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String, String]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "home", null);
__decorate([
    (0, common_1.Get)('nav'),
    (0, swagger_1.ApiOperation)({ summary: 'Learner sidebar: whether the Certificates link is of use (workspace on + a certificate or a course that gives one), and whether My team is (somebody below, SW52)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], LearnerRuntimeController.prototype, "nav", null);
__decorate([
    (0, common_1.Get)('team'),
    (0, swagger_1.ApiOperation)({ summary: 'The people below the signed-in person, by place and designation, with their course counts (SW52)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, team_dto_1.ListTeamDto]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "team", null);
__decorate([
    (0, common_1.Get)('team/courses'),
    (0, swagger_1.ApiOperation)({ summary: 'The courses that the people below have, with how far they are (SW58)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "teamCourses", null);
__decorate([
    (0, common_1.Get)('team/report/courses.csv'),
    (0, common_1.Header)('Content-Type', 'text/csv; charset=utf-8'),
    (0, common_1.Header)('Content-Disposition', 'attachment; filename="course-report.csv"'),
    (0, common_1.Header)('Cache-Control', 'no-store'),
    (0, swagger_1.ApiOperation)({ summary: 'The course report of the people below as a CSV file (SW71)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "teamCoursesCsv", null);
__decorate([
    (0, common_1.Get)('team/report/people.csv'),
    (0, common_1.Header)('Content-Type', 'text/csv; charset=utf-8'),
    (0, common_1.Header)('Content-Disposition', 'attachment; filename="karyakar-report.csv"'),
    (0, common_1.Header)('Cache-Control', 'no-store'),
    (0, swagger_1.ApiOperation)({ summary: 'The report of each person below as a CSV file, with the search and filter of the list (SW71)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, team_dto_1.ListTeamDto]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "teamPeopleCsv", null);
__decorate([
    (0, common_1.Get)('team/:userId/courses'),
    (0, swagger_1.ApiOperation)({ summary: 'The courses of one person below, with the progress (SW58)' }),
    __param(0, (0, common_1.Param)('userId', common_1.ParseUUIDPipe)),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "teamMemberCourses", null);
__decorate([
    (0, common_1.Get)('my-courses'),
    (0, swagger_1.ApiOperation)({ summary: "The learner's enrolments" }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "myCourses", null);
__decorate([
    (0, common_1.Get)('courses/:enrolmentId'),
    (0, swagger_1.ApiOperation)({ summary: 'Course detail with curriculum + lock state' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "courseDetail", null);
__decorate([
    (0, common_1.Get)('courses/:enrolmentId/lessons/:lessonId'),
    (0, swagger_1.ApiOperation)({ summary: 'Fetch a lesson for rendering (drip re-evaluated)' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Param)('lessonId')),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "lesson", null);
__decorate([
    (0, common_1.Post)('courses/:enrolmentId/lessons/:lessonId/complete'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Mark a lesson complete' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Param)('lessonId')),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "complete", null);
__decorate([
    (0, common_1.Patch)('courses/:enrolmentId/lessons/:lessonId/position'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({
        summary: 'Save the learner position within a lesson',
        description: 'OP200: video and audio answer with what the server counted (counted_seconds, length_seconds, percent, required_percent, ready); other types answer {}.',
    }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, common_1.Param)('lessonId')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, learner_progress_dto_1.SavePositionDto, Object]),
    __metadata("design:returntype", Promise)
], LearnerRuntimeController.prototype, "position", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Get)('link/:token'),
    (0, swagger_1.ApiOperation)({ summary: 'Record an External link click and go to the site' }),
    __param(0, (0, common_1.Param)('token')),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], LearnerRuntimeController.prototype, "linkClick", null);
__decorate([
    (0, common_1.Get)('enrolments/:enrolmentId/completion-summary'),
    (0, swagger_1.ApiOperation)({ summary: 'Course completion summary' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "completionSummary", null);
__decorate([
    (0, common_1.Get)('enrolments/:enrolmentId/certificate.pdf'),
    (0, swagger_1.ApiOperation)({ summary: 'Download certificate PDF (ships in M6)' }),
    __param(0, (0, common_1.Param)('enrolmentId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], LearnerRuntimeController.prototype, "certificate", null);
exports.LearnerRuntimeController = LearnerRuntimeController = __decorate([
    (0, swagger_1.ApiTags)('learner'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('learner'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:paramtypes", [learner_runtime_service_1.LearnerRuntimeService,
        team_service_1.TeamService])
], LearnerRuntimeController);
//# sourceMappingURL=learner-runtime.controller.js.map