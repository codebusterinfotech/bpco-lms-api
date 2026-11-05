// src/modules/enrolments/enrolment-expiry.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { Course } from '../../entities/tenant/course.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { NotificationService } from '../notifications/notification.service';
import { AdminEnrolmentsService } from './admin-enrolments.service';

/**
 * Ends a completion when the course's validity period has passed (LF5, DEC-106).
 * Completing a course sets `enrolments.expires_at` = completion + validity days; this job then
 * marks the enrolment Expired. Progress is kept; the learner can still open the course read-only.
 * Active (unfinished) enrolments never expire here.
 *
 * LF12 (DEC-107): in the same transaction it applies the course's re-enrolment policy:
 * none = just Expired; notify_only = notice to the learner and the workspace admins;
 * auto_renew = a fresh new enrolment, or a notice to the admins when it cannot run.
 */
@Injectable()
export class EnrolmentExpiryService {
  private readonly logger = new Logger(EnrolmentExpiryService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
    private readonly enrolments: AdminEnrolmentsService,
    private readonly notifications: NotificationService,
  ) {}

  /** Hourly, so a completion that expires during the day shows the same day. */
  @Cron('20 * * * *', { name: 'enrolment-expiry' })
  async syncAll(): Promise<void> {
    if (this.running) {
      this.logger.warn('Previous expiry run still in progress: skipping this tick.');
      return;
    }
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          const { expired } = await this.syncTenant(tenant.schemaName);
          if (expired) this.logger.log(`[${tenant.subdomain}] ${expired} completion(s) expired`);
        } catch (err) {
          // One broken tenant schema must not stop the rest.
          this.logger.error(`[${tenant.subdomain}] expiry run failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  /** One tenant schema: completed enrolments past their expires_at become expired, then each course's policy runs. */
  async syncTenant(schema: string): Promise<{ expired: number }> {
    return this.tenantDb.runInSchema(schema, async (m) => {
      const res = await m.query(
        `UPDATE enrolments SET status = 'expired', updated_at = now()
          WHERE status = 'completed' AND expires_at IS NOT NULL AND expires_at < now()
          RETURNING id`,
      );
      const ids = this.rowsOf(res).map((r) => (r as { id: string }).id);
      for (const id of ids) await this.applyPolicy(m, id);
      return { expired: ids.length };
    });
  }

  /** LF12: what the course's re-enrolment policy does for one just-expired completion. */
  private async applyPolicy(m: EntityManager, enrolmentId: string): Promise<void> {
    const prior = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
    if (!prior) return;
    const course = await m.getRepository(Course).findOne({ where: { id: prior.courseId } });
    if (!course || course.reEnrolmentPolicy === 'none') return;
    const learner = (await m.query(`SELECT name, status FROM users WHERE id = $1`, [prior.userId]))[0] as { name: string; status: string } | undefined;
    const name = learner?.name ?? 'A learner';
    const meta = { course_id: course.id, enrolment_id: prior.id };
    const adminLink = `/courses/${course.id}/enrolments/${prior.id}`;

    if (course.reEnrolmentPolicy === 'notify_only') {
      await this.notifications.create(m, {
        userId: prior.userId, eventKey: 'completion_expired', title: 'Training expired',
        body: `Your training in ${course.title} has expired. Your admin will re-enrol you.`, icon: 'clock',
        actionUrl: `/courses/${prior.id}`, actionLabel: 'View course', metadata: meta,
      });
      await this.notifyAdmins(m, {
        eventKey: 'learner_completion_expired', title: 'Training expired',
        body: `${name}'s completion of ${course.title} has expired. Re-enrol them from the enrolment page.`,
        actionUrl: adminLink, metadata: meta,
      });
      return;
    }

    if (course.reEnrolmentPolicy === 'auto_renew') {
      const active = await m.getRepository(Enrolment).findOne({ where: { userId: prior.userId, courseId: course.id, status: 'active' } });
      const reason =
        learner?.status !== 'active' ? 'the learner is not active'
        : course.status !== 'published' ? 'the course is not published'
        : active ? 'the learner already has an active enrolment in it'
        : null;
      if (reason) {
        await this.notifyAdmins(m, {
          eventKey: 'auto_reenrol_skipped', title: 'Auto re-enrol skipped',
          body: `${name}'s completion of ${course.title} has expired, but they were not re-enrolled because ${reason}.`,
          actionUrl: adminLink, metadata: meta,
        });
        return;
      }
      const fresh = await this.enrolments.createAutoRenewal(m, prior, course);
      await this.notifications.create(m, {
        userId: prior.userId, eventKey: 're_enrolled', title: 'Re-enrolled in course',
        body: `Your training in ${course.title} has expired, so you have been enrolled again. Please complete it again.`, icon: 'refresh',
        actionUrl: `/courses/${fresh.id}`, actionLabel: 'Start course',
        metadata: { ...meta, new_enrolment_id: fresh.id, previous_enrolment_id: prior.id },
      });
    }
  }

  /** In-app notice to every active workspace admin. */
  private async notifyAdmins(
    m: EntityManager,
    n: { eventKey: string; title: string; body: string; actionUrl: string; metadata: Record<string, unknown> },
  ): Promise<void> {
    const admins = (await m.query(
      `SELECT DISTINCT ur.user_id FROM user_roles ur JOIN users u ON u.id = ur.user_id
        WHERE ur.role = 'tenant_admin' AND u.status = 'active'`,
    )) as { user_id: string }[];
    for (const a of admins) {
      await this.notifications.create(m, { userId: a.user_id, icon: 'clock', actionLabel: 'Open enrolment', ...n });
    }
  }

  /** `m.query` on an UPDATE ... RETURNING gives [rows, count] on Postgres. */
  private rowsOf(result: unknown): unknown[] {
    if (!Array.isArray(result)) return [];
    return Array.isArray(result[0]) ? (result[0] as unknown[]) : result;
  }

}
