"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminDashboardModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const roles_guard_1 = require("../../common/guards/roles.guard");
const redis_service_1 = require("../../common/services/redis.service");
const admin_dashboard_controller_1 = require("./admin-dashboard.controller");
const admin_dashboard_service_1 = require("./admin-dashboard.service");
const dashboard_cache_service_1 = require("./cache/dashboard-cache.service");
const refresh_rate_limiter_service_1 = require("./cache/refresh-rate-limiter.service");
const kpis_aggregator_1 = require("./aggregators/kpis.aggregator");
const trend_chart_aggregator_1 = require("./aggregators/trend-chart.aggregator");
const activity_feed_aggregator_1 = require("./aggregators/activity-feed.aggregator");
const top_courses_aggregator_1 = require("./aggregators/top-courses.aggregator");
const alerts_aggregator_1 = require("./aggregators/alerts.aggregator");
const setup_aggregator_1 = require("./aggregators/setup.aggregator");
const waiting_aggregator_1 = require("./aggregators/waiting.aggregator");
const plan_aggregator_1 = require("./aggregators/plan.aggregator");
const people_aggregator_1 = require("./aggregators/people.aggregator");
let AdminDashboardModule = class AdminDashboardModule {
};
exports.AdminDashboardModule = AdminDashboardModule;
exports.AdminDashboardModule = AdminDashboardModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule],
        controllers: [admin_dashboard_controller_1.AdminDashboardController],
        providers: [
            admin_dashboard_service_1.AdminDashboardService,
            dashboard_cache_service_1.DashboardCacheService,
            refresh_rate_limiter_service_1.RefreshRateLimiterService,
            redis_service_1.RedisService,
            roles_guard_1.RolesGuard,
            kpis_aggregator_1.KpisAggregator,
            trend_chart_aggregator_1.TrendChartAggregator,
            activity_feed_aggregator_1.ActivityFeedAggregator,
            top_courses_aggregator_1.TopCoursesAggregator,
            alerts_aggregator_1.AlertsAggregator,
            setup_aggregator_1.SetupAggregator,
            waiting_aggregator_1.WaitingAggregator,
            plan_aggregator_1.PlanAggregator,
            people_aggregator_1.PeopleAggregator,
        ],
    })
], AdminDashboardModule);
//# sourceMappingURL=admin-dashboard.module.js.map