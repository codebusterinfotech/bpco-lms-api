// src/modules/admin-dashboard/admin-dashboard.service.ts
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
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
import type { DashboardSummary, DashboardWarning } from './dashboard.types';

/**
 * M6.5 dashboard orchestrator (backend implementation-notes §3). Cache-first
 * read; on miss, runs all five widget aggregators in parallel, each wrapped with
 * a 3s timeout + per-widget error capture so one widget's failure degrades to
 * `null` + a warnings[] entry rather than failing the whole payload.
 */
@Injectable()
export class AdminDashboardService {
  private readonly WIDGET_TIMEOUT_MS = 3000;
  private readonly logger = new Logger('AdminDashboard');

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly cache: DashboardCacheService,
    private readonly rateLimiter: RefreshRateLimiterService,
    private readonly kpisAgg: KpisAggregator,
    private readonly trendAgg: TrendChartAggregator,
    private readonly feedAgg: ActivityFeedAggregator,
    private readonly topAgg: TopCoursesAggregator,
    private readonly alertsAgg: AlertsAggregator,
    private readonly setupAgg: SetupAggregator,
    private readonly waitingAgg: WaitingAggregator,
    private readonly planAgg: PlanAggregator,
    private readonly peopleAgg: PeopleAggregator,
  ) {}

  async getSummary(subdomain: string): Promise<DashboardSummary> {
    const cached = await this.cache.get(subdomain);
    if (cached) return { ...cached, cache_hit: true };

    try {
      const payload = await this.compute(subdomain);
      await this.cache.set(subdomain, payload);
      return payload;
    } catch (e) {
      this.logger.error(`Dashboard compute failed for ${subdomain}: ${(e as Error).message}`);
      throw new HttpException(
        {
          error: 'dashboard_unavailable',
          message: 'The dashboard is temporarily unavailable. Please try again in a few minutes.',
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async refresh(subdomain: string, adminUserId: string): Promise<void> {
    const { allowed, retryAfterSeconds } = await this.rateLimiter.check(adminUserId);
    if (!allowed) {
      throw new HttpException(
        {
          error: 'refresh_rate_limited',
          message: 'Please wait a moment before refreshing again.',
          retry_after_seconds: retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.cache.delete(subdomain);
  }

  /** LF49 "Hide this" on Get started: remembered for the workspace; the cache is cleared so it shows at once. */
  async hideSetup(subdomain: string): Promise<void> {
    await this.setupAgg.hide();
    await this.cache.delete(subdomain);
  }

  private async compute(subdomain: string): Promise<DashboardSummary> {
    const warnings: DashboardWarning[] = [];
    const displayName = await this.tenantDisplayName(subdomain);

    const [kpis, trend, feed, top, alerts, setup, waiting, onTime, hours, departments, plan, joiners, dueAhead] =
      await Promise.all([
        this.runWithTimeout('kpis', () => this.kpisAgg.run(), warnings),
        this.runWithTimeout('trend_chart', () => this.trendAgg.run(), warnings),
        this.runWithTimeout('activity_feed', () => this.feedAgg.run(), warnings),
        this.runWithTimeout('top_courses', () => this.topAgg.run(), warnings),
        this.runWithTimeout('alerts', () => this.alertsAgg.run(subdomain), warnings),
        // LF49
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

  private async tenantDisplayName(subdomain: string): Promise<string> {
    const rows = await this.tenantDb.runInTenant((m) =>
      m.query(`SELECT name FROM public.tenants WHERE subdomain = $1`, [subdomain]),
    );
    return rows[0]?.name ?? subdomain;
  }

  /** 3s-bounded widget run; failure -> null + a warnings[] entry (never throws). */
  private async runWithTimeout<T>(
    name: string,
    task: () => Promise<T>,
    warnings: DashboardWarning[],
  ): Promise<T | null> {
    try {
      return await Promise.race([
        task(),
        new Promise<T>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), this.WIDGET_TIMEOUT_MS),
        ),
      ]);
    } catch (e) {
      const msg = (e as Error).message;
      this.logger.warn(`Widget ${name} failed: ${msg}`);
      warnings.push({ widget: name, reason: msg === 'timeout' ? 'query_timeout' : 'query_failed' });
      return null;
    }
  }
}
