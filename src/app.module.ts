// src/app.module.ts
import { InternalModule } from './modules/internal/internal.module';
import { SsoModule } from './modules/sso/sso.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';
import { RateLimitModule } from './common/rate-limit/rate-limit';
import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { BullModule } from '@nestjs/bull';
import dataSource from './database/data-source';
import { envValidationSchema } from './config/env.validation';
import { TenantMiddleware } from './common/middleware/tenant.middleware';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { OrgModule } from './modules/org/org.module';
import { CoursesModule } from './modules/courses/courses.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { EnrolmentsModule } from './modules/enrolments/enrolments.module';
import { LearnerModule } from './modules/learner/learner.module';
import { ReportsModule } from './modules/reports/reports.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { AdminDashboardModule } from './modules/admin-dashboard/admin-dashboard.module';
import { SettingsModule } from './modules/settings/settings.module';
import { AuditLogsModule } from './modules/audit/audit-logs.module';

@Module({
  imports: [
    // Signed internal API for the marketing API (BP-2.1).
    InternalModule,
    // Sign-in from the client's own app (client copy, SW17). Off unless SSO_API_KEY is set.
    SsoModule,
    // Workspace status for banners and the paused page (BP-1.7).
    WorkspaceModule,
    // Rate limits on sign-in and related endpoints (BP-1.6).
    RateLimitModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    TypeOrmModule.forRoot({
      ...dataSource.options,
      autoLoadEntities: true,
    }),
    BullModule.forRoot({
      redis: {
        host: process.env.REDIS_HOST,
        port: parseInt(process.env.REDIS_PORT || '6379', 10),
        password: process.env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    }),
    ScheduleModule.forRoot(),
    // Global data-access providers (TenantDataSourceService, provisioning, Tenant repo)
    DatabaseModule,
    HealthModule,
    AuthModule,
    UsersModule,
    OrgModule,
    CoursesModule,
    NotificationsModule,
    EnrolmentsModule,
    LearnerModule,
    ReportsModule,
    CertificatesModule,
    AdminDashboardModule,
    SettingsModule,
    AuditLogsModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
