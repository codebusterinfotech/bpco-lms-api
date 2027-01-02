"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const internal_module_1 = require("./modules/internal/internal.module");
const sso_module_1 = require("./modules/sso/sso.module");
const workspace_module_1 = require("./modules/workspace/workspace.module");
const rate_limit_1 = require("./common/rate-limit/rate-limit");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const config_1 = require("@nestjs/config");
const schedule_1 = require("@nestjs/schedule");
const bull_1 = require("@nestjs/bull");
const data_source_1 = __importDefault(require("./database/data-source"));
const env_validation_1 = require("./config/env.validation");
const tenant_middleware_1 = require("./common/middleware/tenant.middleware");
const database_module_1 = require("./database/database.module");
const health_module_1 = require("./modules/health/health.module");
const auth_module_1 = require("./modules/auth/auth.module");
const users_module_1 = require("./modules/users/users.module");
const org_module_1 = require("./modules/org/org.module");
const courses_module_1 = require("./modules/courses/courses.module");
const notifications_module_1 = require("./modules/notifications/notifications.module");
const enrolments_module_1 = require("./modules/enrolments/enrolments.module");
const learner_module_1 = require("./modules/learner/learner.module");
const reports_module_1 = require("./modules/reports/reports.module");
const certificates_module_1 = require("./modules/certificates/certificates.module");
const admin_dashboard_module_1 = require("./modules/admin-dashboard/admin-dashboard.module");
const settings_module_1 = require("./modules/settings/settings.module");
const audit_logs_module_1 = require("./modules/audit/audit-logs.module");
let AppModule = class AppModule {
    configure(consumer) {
        consumer.apply(tenant_middleware_1.TenantMiddleware).forRoutes('*');
    }
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            internal_module_1.InternalModule,
            sso_module_1.SsoModule,
            workspace_module_1.WorkspaceModule,
            rate_limit_1.RateLimitModule,
            config_1.ConfigModule.forRoot({
                isGlobal: true,
                validationSchema: env_validation_1.envValidationSchema,
            }),
            typeorm_1.TypeOrmModule.forRoot({
                ...data_source_1.default.options,
                autoLoadEntities: true,
            }),
            bull_1.BullModule.forRoot({
                redis: {
                    host: process.env.REDIS_HOST,
                    port: parseInt(process.env.REDIS_PORT || '6379', 10),
                    password: process.env.REDIS_PASSWORD || undefined,
                    maxRetriesPerRequest: null,
                    enableReadyCheck: false,
                },
            }),
            schedule_1.ScheduleModule.forRoot(),
            database_module_1.DatabaseModule,
            health_module_1.HealthModule,
            auth_module_1.AuthModule,
            users_module_1.UsersModule,
            org_module_1.OrgModule,
            courses_module_1.CoursesModule,
            notifications_module_1.NotificationsModule,
            enrolments_module_1.EnrolmentsModule,
            learner_module_1.LearnerModule,
            reports_module_1.ReportsModule,
            certificates_module_1.CertificatesModule,
            admin_dashboard_module_1.AdminDashboardModule,
            settings_module_1.SettingsModule,
            audit_logs_module_1.AuditLogsModule,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map