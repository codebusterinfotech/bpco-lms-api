// src/modules/admin-dashboard/admin-dashboard.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { RedisService } from '../../common/services/redis.service';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { DashboardCacheService } from './cache/dashboard-cache.service';
import { RefreshRateLimiterService } from './cache/refresh-rate-limiter.service';
import { KpisAggregator } from './aggregators/kpis.aggregator';
import { TrendChartAggregator } from './aggregators/trend-chart.aggregator';
import { ActivityFeedAggregator } from './aggregators/activity-feed.aggregator';
import { TopCoursesAggregator } from './aggregators/top-courses.aggregator';
import { AlertsAggregator } from './aggregators/alerts.aggregator';
import { SetupAggregator } from './aggregators/setup.aggregator';
import { WaitingAggregator } from './aggregators/waiting.aggregator';
import { PlanAggregator } from './aggregators/plan.aggregator';
import { PeopleAggregator } from './aggregators/people.aggregator';

/**
 * M6.5 Admin Dashboard. Read-only aggregation module over M2-M6 tables.
 * TenantDataSourceService is provided globally by DatabaseModule; AuthModule
 * supplies JwtAuthGuard for the admin guard stack.
 */
@Module({
  imports: [AuthModule],
  controllers: [AdminDashboardController],
  providers: [
    AdminDashboardService,
    DashboardCacheService,
    RefreshRateLimiterService,
    RedisService,
    RolesGuard,
    KpisAggregator,
    TrendChartAggregator,
    ActivityFeedAggregator,
    TopCoursesAggregator,
    AlertsAggregator,
    SetupAggregator,
    WaitingAggregator,
    PlanAggregator,
    PeopleAggregator,
  ],
})
export class AdminDashboardModule {}
