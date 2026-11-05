// src/modules/notifications/notification.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager, In, MoreThan, Not } from 'typeorm';
import { Subject } from 'rxjs';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Notification } from '../../entities/tenant/notification.entity';

export interface CreateNotificationInput {
  userId: string;
  eventKey: string;
  title: string;
  body: string;
  icon?: string | null;
  priority?: 'low' | 'normal' | 'high';
  actionUrl?: string | null;
  actionLabel?: string | null;
  metadata?: Record<string, unknown>;
  /** Events flagged mandatory bypass the user opt-out (e.g. `overdue`). */
  mandatory?: boolean;
}

/** Which app's bell a notice belongs to (LF7). */
export type NoticeApp = 'learner' | 'admin';
/** default_recipient values whose notices go to the admin app; every other notice is a learner notice. */
const ADMIN_RECIPIENTS = ['tenant_admin', 'all_tenant_admins', 'manager'];
const APP_KEYS_TTL_MS = 5 * 60_000;

interface SseMessage {
  data: string; // JSON
  type?: string;
  id?: string;
}

/**
 * Notification inbox + real-time fan-out (scope §23, M4 §8).
 *
 * `create()` is transactional — it takes the caller's EntityManager so a
 * notification is written in the same tenant transaction as the event that
 * triggered it (enrolment created, course completed, quiz passed). SSE delivery
 * is a best-effort in-process fan-out: M1 was specced to wire a shared bus but
 * did not, so this uses a per-process RxJS Subject keyed by userId. Adequate for
 * a single-instance deployment; a Redis pub/sub bus is the multi-instance path.
 */
@Injectable()
export class NotificationService {
  private readonly streams = new Map<string, Subject<SseMessage>>();
  /** Admin notice types from public.notification_event_types, cached briefly (LF7). */
  private adminKeys: { keys: Set<string>; at: number } | null = null;

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** Write a notification inside the caller's transaction, honouring opt-out. */
  async create(m: EntityManager, input: CreateNotificationInput): Promise<Notification | null> {
    if (!input.mandatory) {
      const pref = await m.query(
        `SELECT in_app_enabled FROM user_notification_preferences
         WHERE user_id = $1 AND event_key = $2 LIMIT 1`,
        [input.userId, input.eventKey],
      );
      if (pref.length && pref[0].in_app_enabled === false) return null;
    }
    const repo = m.getRepository(Notification);
    const row = await repo.save(
      repo.create({
        userId: input.userId,
        eventKey: input.eventKey,
        title: input.title,
        body: input.body,
        icon: input.icon ?? null,
        priority: input.priority ?? 'normal',
        actionUrl: input.actionUrl ?? null,
        actionLabel: input.actionLabel ?? null,
        metadata: input.metadata ?? {},
      }),
    );
    this.publish(row);
    return row;
  }

  /** Emit a `notification.created` SSE event to any connected listeners. */
  private publish(n: Notification): void {
    const subject = this.streams.get(n.userId);
    if (!subject) return;
    subject.next({
      type: 'notification.created',
      id: n.id,
      data: JSON.stringify({
        id: n.id,
        event_key: n.eventKey,
        title: n.title,
        body: n.body,
        action_url: n.actionUrl,
        metadata: n.metadata,
        created_at: n.createdAt.toISOString(),
      }),
    });
  }

  /** Subscribe an SSE listener for a user; caller unsubscribes on disconnect. */
  subscribe(userId: string): Subject<SseMessage> {
    let subject = this.streams.get(userId);
    if (!subject) {
      subject = new Subject<SseMessage>();
      this.streams.set(userId, subject);
    }
    return subject;
  }

  // ---- inbox -----------------------------------------------------------------

  async list(
    userId: string,
    q: {
      unread_only?: boolean;
      event_keys?: string[];
      since?: string;
      page?: number;
      page_size?: number;
    },
    app: NoticeApp = 'learner',
  ) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Notification);
      const page = Math.max(1, q.page ?? 1);
      const pageSize = Math.min(100, Math.max(1, q.page_size ?? 25));
      const appKey = await this.appKeyFilter(m, app);
      const where: Record<string, unknown> = { userId, isArchived: false, eventKey: appKey };
      if (q.unread_only) where.isRead = false;
      if (q.event_keys?.length) {
        const own = q.event_keys.filter((k) => this.appOf(k) === app);
        where.eventKey = In(own.length ? own : ['__none__']);
      }
      if (q.since) {
        const since = new Date(q.since);
        if (!isNaN(since.getTime())) where.createdAt = MoreThan(since);
      }
      const [rows, total] = await repo.findAndCount({
        where,
        order: { createdAt: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const unreadCount = await repo.count({ where: { userId, isArchived: false, isRead: false, eventKey: appKey } });
      return {
        data: rows.map((n) => this.toDto(n)),
        unread_count: unreadCount,
        pagination: {
          page,
          page_size: pageSize,
          total,
          total_pages: Math.ceil(total / pageSize),
        },
      };
    });
  }

  async markRead(userId: string, id: string, app: NoticeApp = 'learner') {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Notification);
      const n = await repo.findOne({ where: { id } });
      if (!n) throw new NotFoundException({ error: { code: 'not_found', message: 'Notification not found.' } });
      if (n.userId !== userId)
        throw new NotFoundException({ error: { code: 'not_found', message: 'Notification not found.' } });
      if (!n.isRead) {
        n.isRead = true;
        n.readAt = new Date();
        await repo.save(n);
      }
      const unreadCount = await repo.count({ where: { userId, isArchived: false, isRead: false, eventKey: await this.appKeyFilter(m, app) } });
      return { id: n.id, is_read: true, read_at: n.readAt!.toISOString(), unread_count: unreadCount };
    });
  }

  async markAllRead(userId: string, app: NoticeApp = 'learner') {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Notification);
      const now = new Date();
      const res = await repo.update(
        { userId, isArchived: false, isRead: false, eventKey: await this.appKeyFilter(m, app) },
        { isRead: true, readAt: now },
      );
      return { marked_read_count: res.affected ?? 0, unread_count: 0 };
    });
  }

  /** The app a notice type belongs to, from the cached catalog (unknown types count as learner). */
  appOf(eventKey: string): NoticeApp {
    return this.adminKeys?.keys.has(eventKey) ? 'admin' : 'learner';
  }

  /** Where-clause for one app's notices; refreshes the admin types from the catalog when stale. */
  private async appKeyFilter(m: EntityManager, app: NoticeApp) {
    if (!this.adminKeys || Date.now() - this.adminKeys.at > APP_KEYS_TTL_MS) {
      const rows = (await m.query(
        `SELECT event_key FROM public.notification_event_types WHERE default_recipient = ANY($1)`,
        [ADMIN_RECIPIENTS],
      )) as { event_key: string }[];
      this.adminKeys = { keys: new Set(rows.map((r) => r.event_key)), at: Date.now() };
    }
    const keys = [...this.adminKeys.keys];
    if (!keys.length) keys.push('__none__'); // IN () is not valid SQL
    return app === 'admin' ? In(keys) : Not(In(keys));
  }

  private toDto(n: Notification) {
    return {
      id: n.id,
      event_key: n.eventKey,
      title: n.title,
      body: n.body,
      icon: n.icon,
      priority: n.priority,
      action_url: n.actionUrl,
      action_label: n.actionLabel,
      metadata: n.metadata ?? {},
      is_read: n.isRead,
      read_at: n.readAt ? n.readAt.toISOString() : null,
      created_at: n.createdAt.toISOString(),
    };
  }
}
