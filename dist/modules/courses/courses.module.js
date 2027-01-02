"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoursesModule = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const auth_module_1 = require("../auth/auth.module");
const enrolments_module_1 = require("../enrolments/enrolments.module");
const certificates_module_1 = require("../certificates/certificates.module");
const audit_service_1 = require("../../common/services/audit.service");
const roles_guard_1 = require("../../common/guards/roles.guard");
const course_access_guard_1 = require("../../common/guards/course-access.guard");
const tiptap_sanitizer_service_1 = require("../../common/services/tiptap-sanitizer.service");
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const bunny_stream_service_1 = require("../../common/services/bunny-stream.service");
const bunny_retention_service_1 = require("./services/bunny-retention.service");
const bunny_cleanup_service_1 = require("./services/bunny-cleanup.service");
const storage_file_cleanup_service_1 = require("./services/storage-file-cleanup.service");
const video_size_service_1 = require("./services/video-size.service");
const video_status_service_1 = require("./services/video-status.service");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const categories_controller_1 = require("./controllers/categories.controller");
const categories_service_1 = require("./services/categories.service");
const courses_controller_1 = require("./controllers/courses.controller");
const courses_service_1 = require("./services/courses.service");
const modules_controller_1 = require("./controllers/modules.controller");
const modules_service_1 = require("./services/modules.service");
const lessons_controller_1 = require("./controllers/lessons.controller");
const lessons_service_1 = require("./services/lessons.service");
const lesson_content_controller_1 = require("./controllers/lesson-content.controller");
const lesson_content_service_1 = require("./services/lesson-content.service");
const quiz_controller_1 = require("./controllers/quiz.controller");
const quiz_service_1 = require("./services/quiz.service");
const media_proxy_controller_1 = require("./controllers/media-proxy.controller");
const bunny_webhook_controller_1 = require("./controllers/bunny-webhook.controller");
const team_alert_service_1 = require("../../common/services/team-alert.service");
const slug_service_1 = require("./services/slug.service");
const publish_validator_service_1 = require("./services/publish-validator.service");
let CoursesModule = class CoursesModule {
};
exports.CoursesModule = CoursesModule;
exports.CoursesModule = CoursesModule = __decorate([
    (0, common_1.Module)({
        imports: [
            auth_module_1.AuthModule,
            enrolments_module_1.EnrolmentsModule,
            certificates_module_1.CertificatesModule,
            typeorm_1.TypeOrmModule.forFeature([tenant_entity_1.Tenant], 'default'),
        ],
        controllers: [
            categories_controller_1.CategoriesController,
            courses_controller_1.CoursesController,
            modules_controller_1.ModulesController,
            lessons_controller_1.LessonsController,
            lesson_content_controller_1.LessonContentController,
            quiz_controller_1.QuizController,
            media_proxy_controller_1.MediaProxyController,
            bunny_webhook_controller_1.BunnyWebhookController,
        ],
        providers: [
            categories_service_1.CategoriesService,
            courses_service_1.CoursesService,
            modules_service_1.ModulesService,
            lessons_service_1.LessonsService,
            lesson_content_service_1.LessonContentService,
            quiz_service_1.QuizService,
            slug_service_1.SlugService,
            publish_validator_service_1.PublishValidatorService,
            tiptap_sanitizer_service_1.TipTapSanitizerService,
            bunny_storage_service_1.BunnyStorageService,
            bunny_stream_service_1.BunnyStreamService,
            bunny_retention_service_1.BunnyRetentionService,
            bunny_cleanup_service_1.BunnyCleanupService,
            storage_file_cleanup_service_1.StorageFileCleanupService,
            video_size_service_1.VideoSizeService,
            video_status_service_1.VideoStatusService,
            team_alert_service_1.TeamAlertService,
            audit_service_1.AuditService,
            roles_guard_1.RolesGuard,
            course_access_guard_1.CourseAccessGuard,
        ],
        exports: [lesson_content_service_1.LessonContentService, quiz_service_1.QuizService, bunny_stream_service_1.BunnyStreamService],
    })
], CoursesModule);
//# sourceMappingURL=courses.module.js.map