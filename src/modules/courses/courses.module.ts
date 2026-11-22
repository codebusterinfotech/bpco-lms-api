// src/modules/courses/courses.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { EnrolmentsModule } from '../enrolments/enrolments.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { AuditService } from '../../common/services/audit.service';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CourseAccessGuard } from '../../common/guards/course-access.guard';
import { TipTapSanitizerService } from '../../common/services/tiptap-sanitizer.service';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { BunnyStreamService } from '../../common/services/bunny-stream.service';
import { BunnyRetentionService } from './services/bunny-retention.service';
import { BunnyCleanupService } from './services/bunny-cleanup.service';
import { StorageFileCleanupService } from './services/storage-file-cleanup.service';
import { VideoSizeService } from './services/video-size.service';
import { VideoStatusService } from './services/video-status.service';
import { Tenant } from '../../entities/public/tenant.entity';
import { CategoriesController } from './controllers/categories.controller';
import { CategoriesService } from './services/categories.service';
import { CoursesController } from './controllers/courses.controller';
import { CoursesService } from './services/courses.service';
import { ModulesController } from './controllers/modules.controller';
import { ModulesService } from './services/modules.service';
import { LessonsController } from './controllers/lessons.controller';
import { LessonsService } from './services/lessons.service';
import { LessonContentController } from './controllers/lesson-content.controller';
import { LessonContentService } from './services/lesson-content.service';
import { QuizController } from './controllers/quiz.controller';
import { QuizService } from './services/quiz.service';
import { MediaProxyController } from './controllers/media-proxy.controller';
import { BunnyWebhookController } from './controllers/bunny-webhook.controller';
import { TeamAlertService } from '../../common/services/team-alert.service';
import { SlugService } from './services/slug.service';
import { PublishValidatorService } from './services/publish-validator.service';

@Module({
  // EnrolmentsModule: force lesson-delete re-rolls enrolment progress (no cycle —
  // Enrolments imports Certificates/Notifications, never Courses).
  imports: [
    AuthModule,
    EnrolmentsModule,
    CertificatesModule, // LF6: course signatory changes start the certificate retry
    // BunnyRetentionService walks every tenant schema, so it needs the
    // public tenants table on the default connection.
    TypeOrmModule.forFeature([Tenant], 'default'),
  ],
  controllers: [
    CategoriesController,
    CoursesController,
    ModulesController,
    LessonsController,
    LessonContentController,
    QuizController,
    MediaProxyController,
    BunnyWebhookController,
  ],
  providers: [
    CategoriesService,
    CoursesService,
    ModulesService,
    LessonsService,
    LessonContentService,
    QuizService,
    SlugService,
    PublishValidatorService,
    TipTapSanitizerService,
    BunnyStorageService,
    BunnyStreamService,
    BunnyRetentionService,
    BunnyCleanupService,
    StorageFileCleanupService,
    VideoSizeService,
    VideoStatusService,
    TeamAlertService,
    AuditService,
    RolesGuard,
    CourseAccessGuard,
  ],
  exports: [LessonContentService, QuizService, BunnyStreamService],
})
export class CoursesModule {}
