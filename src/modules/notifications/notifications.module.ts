// src/modules/notifications/notifications.module.ts
import { NotificationSettingsController } from './notification-settings.controller';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { NotificationService } from './notification.service';
import { NotificationsController } from './notifications.controller';
import { AdminNotificationsController } from './admin-notifications.controller';

/**
 * M4 §8 — learner notification inbox + SSE stream, and the NotificationService
 * that other modules (enrolments, learner runtime, quiz submit) call to emit
 * `enrolment_created`, `course_completed`, `quiz_passed`, `re_enrolled` events.
 */
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController, AdminNotificationsController, NotificationSettingsController],
  providers: [NotificationService, RolesGuard],
  exports: [NotificationService],
})
export class NotificationsModule {}
