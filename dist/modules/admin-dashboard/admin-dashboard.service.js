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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminDashboardService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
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
let AdminDashboardService = class AdminDashboardService {
    tenantDb;
    cache;
    rateLimiter;
    kpisAgg;
    trendAgg;
    feedAgg;
    topAgg;
    alertsAgg;
    setupAgg;
    waitingAgg;
    planAgg;
    peopleAgg;
    WIDGET_TIMEOUT_MS = 3000;
    logger = new common_1.Logger('AdminDashboard');
    constructor(tenantDb, cache, rateLimiter, kpisAgg, trendAgg, feedAgg, topAgg, alertsAgg, setupAgg, waitingAgg, planAgg, peopleAgg) {
        this.tenantDb = tenantDb;
        this.cache = cache;
        this.rateLimiter = rateLimiter;
        this.kpisAgg = kpisAgg;
        this.trendAgg = trendAgg;
        this.feedAgg = feedAgg;
        this.topAgg = topAgg;
        this.alertsAgg = alertsAgg;
        this.setupAgg = setupAgg;
        this.waitingAgg = waitingAgg;
        this.planAgg = planAgg;
        this.peopleAgg = peopleAgg;
    }
    async getSummary(subdomain) {
        const cached = await this.cache.get(subdomain);
        if (cached)
            return { ...cached, cache_hit: true };
        try {
            const payload = await this.compute(subdomain);
            await this.cache.set(subdomain, payload);
            return payload;
        }
        catch (e) {
            this.logger.error(`Dashboard compute failed for ${subdomain}: ${e.message}`);
            throw new common_1.HttpException({
                error: 'dashboard_unavailable',
                message: 'The dashboard is temporarily unavailable. Please try again in a few minutes.',
            }, common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async refresh(subdomain, adminUserId) {
        const { allowed, retryAfterSeconds } = await this.rateLimiter.check(adminUserId);
        if (!allowed) {
            throw new common_1.HttpException({
                error: 'refresh_rate_limited',
                message: 'Please wait a moment before refreshing again.',
                retry_after_seconds: retryAfterSeconds,
            }, common_1.HttpStatus.TOO_MANY_REQUESTS);
        }
        await this.cache.delete(subdomain);
    }
    async hideSetup(subdomain) {
        await this.setupAgg.hide();
        await this.cache.delete(subdomain);
    }
    async compute(subdomain) {
        const warnings = [];
        const displayName = await this.tenantDisplayName(subdomain);
        const [kpis, trend, feed, top, alerts, setup, waiting, onTime, hours, departments, plan, joiners, dueAhead] = await Promise.all([
            this.runWithTimeout('kpis', () => this.kpisAgg.run(), warnings),
            this.runWithTimeout('trend_chart', () => this.trendAgg.run(), warnings),
            this.runWithTimeout('activity_feed', () => this.feedAgg.run(), warnings),
            this.runWithTimeout('top_courses', () => this.topAgg.run(), warnings),
            this.runWithTimeout('alerts', () => this.alertsAgg.run(subdomain), warnings),
            this.runWithTimeout('setup', () => this.setupAgg.run(), warnings),
            this.runWithTimeout('waiting', () => this.waitingAgg.run(subdomain), warnings),
            this.runWithTimeout('on_time_rate', () => this.peopleAgg.onTimeRate(), warnings),
            this.runWithTimeout('learning_hours_total', () => this.peopleAgg.learningHoursTotal(), warnings),
            this.runWithTimeout('departments', () => this.peopleAgg.departments(), warnings),
            this.runWithTimeout('plan', () => this.planAgg.run(subdomain), warnings),
            this.runWithTimeout('new_joiners', () => this.peopleAgg.newJoiners(), warnings),
            this.runWithTimeout('due_ahead', () => this.peopleAgg.dueAhead(), warnings),
        ]);
        return {
            tenant_id: subdomain,
            tenant_display_name: displayName,
            generated_at: new Date().toISOString(),
            cache_hit: false,
            kpis,
            trend_chart: trend,
            activity_feed: feed,
            top_courses: top,
            alerts,
            setup,
            waiting,
            on_time_rate: onTime,
            learning_hours_total: hours,
            departments,
            plan,
            new_joiners: joiners,
            due_ahead: dueAhead,
            warnings,
        };
    }
    async tenantDisplayName(subdomain) {
        const rows = await this.tenantDb.runInTenant((m) => m.query(`SELECT name FROM public.tenants WHERE subdomain = $1`, [subdomain]));
        return rows[0]?.name ?? subdomain;
    }
    async runWithTimeout(name, task, warnings) {
        try {
            return await Promise.race([
                task(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), this.WIDGET_TIMEOUT_MS)),
            ]);
        }
        catch (e) {
            const msg = e.message;
            this.logger.warn(`Widget ${name} failed: ${msg}`);
            warnings.push({ widget: name, reason: msg === 'timeout' ? 'query_timeout' : 'query_failed' });
            return null;
        }
    }
};
exports.AdminDashboardService = AdminDashboardService;
exports.AdminDashboardService = AdminDashboardService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        dashboard_cache_service_1.DashboardCacheService,
        refresh_rate_limiter_service_1.RefreshRateLimiterService,
        kpis_aggregator_1.KpisAggregator,
        trend_chart_aggregator_1.TrendChartAggregator,
        activity_feed_aggregator_1.ActivityFeedAggregator,
        top_courses_aggregator_1.TopCoursesAggregator,
        alerts_aggregator_1.AlertsAggregator,
        setup_aggregator_1.SetupAggregator,
        waiting_aggregator_1.WaitingAggregator,
        plan_aggregator_1.PlanAggregator,
        people_aggregator_1.PeopleAggregator])
], AdminDashboardService);
//# sourceMappingURL=admin-dashboard.service.js.map