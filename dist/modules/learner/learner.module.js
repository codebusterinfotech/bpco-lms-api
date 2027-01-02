"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LearnerModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const courses_module_1 = require("../courses/courses.module");
const enrolments_module_1 = require("../enrolments/enrolments.module");
const notifications_module_1 = require("../notifications/notifications.module");
const certificates_module_1 = require("../certificates/certificates.module");
const quiz_attempt_controller_1 = require("./quiz-attempt.controller");
const quiz_attempt_service_1 = require("./quiz-attempt.service");
const learner_runtime_controller_1 = require("./learner-runtime.controller");
const learner_runtime_service_1 = require("./learner-runtime.service");
const team_service_1 = require("./team.service");
let LearnerModule = class LearnerModule {
};
exports.LearnerModule = LearnerModule;
exports.LearnerModule = LearnerModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, courses_module_1.CoursesModule, enrolments_module_1.EnrolmentsModule, notifications_module_1.NotificationsModule, certificates_module_1.CertificatesModule],
        controllers: [quiz_attempt_controller_1.QuizAttemptController, learner_runtime_controller_1.LearnerRuntimeController],
        providers: [quiz_attempt_service_1.QuizAttemptService, learner_runtime_service_1.LearnerRuntimeService, team_service_1.TeamService],
    })
], LearnerModule);
//# sourceMappingURL=learner.module.js.map