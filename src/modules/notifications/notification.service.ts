// src/modules/notifications/notification.service.ts
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { TAKEN_BACK_SQL } from '../enrolments/taken-back';
import { SENT_NOTICES } from './sent-notices';
import { EntityManager, FindOperator, In, MoreThan, Not } from 'typeorm';
import { Observable, Subject } from 'rxjs';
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
/** SEC93 (L1): workspace schema + user id; user ids are only unique inside one workspace. */
const streamKey = (schema: string, userId: string): string => `${schema}:${userId}`;

@Injectable()
export class NotificationService {
  private readonly streams = new Map<string, Subject<SseMessage>>();
  /** From public.notification_event_types, cached briefly: admin types (LF7), mandatory types and recipients (LF15). */
  private catalog: { adminKeys: Set<string>; mandatory: Set<string>; recipients: Map<string, string>; at: number } | null = null;

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** Write a notification inside the caller's transaction, honouring opt-out. */
  async create(m: EntityManager, input: CreateNotificationInput): Promise<Notification | null> {
    const mandatory = !!input.mandatory || (await this.loadCatalog(m)).mandatory.has(input.eventKey);
    if (!mandatory) {
      // LF15: a type the workspace admin switched off is not sent to anyone; no saved row means on.
      const ws = await m.query(`SELECT in_app_enabled FROM tenant_notification_settings WHERE event_key = $1 LIMIT 1`, [input.eventKey]);
      if (ws.length && ws[0].in_app_enabled === false) return null;
    }
    if (!mandatory) {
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
    // SEC93 (L1): live streams are keyed by workspace schema + user, so the schema comes from this
    // transaction itself (works for request and background jobs alike).
    const [{ s }] = (await m.query(`SELECT current_schema() AS s`)) as { s: string }[];
    this.publish(s, row);
    return row;
  }

  /** Emit a `notification.created` SSE event to any connected listeners. */
  private publish(schema: string, n: Notification): void {
    const subject = this.streams.get(streamKey(schema, n.userId));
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

  /**
   * A user's live notices, for one SSE connection. OP115: when the user's last connection
   * closes, their entry is removed, so the map holds only people connected right now
   * (before, one entry per user stayed until the next restart).
   */
  subscribe(schema: string, userId: string): Observable<SseMessage> {
    const key = streamKey(schema, userId); // SEC93 (L1): one workspace's user never shares a stream with another's
    return new Observable<SseMessage>((sub) => {
      let subject = this.streams.get(key);
      if (!subject) {
        subject = new Subject<SseMessage>();
        this.streams.set(key, subject);
      }
      const inner = subject.subscribe(sub);
      return () => {
        inner.unsubscribe();
        if (!subject!.observed && this.streams.get(key) === subject) this.streams.delete(key);
      };
    });
  }

  /** How many users have a live stream open in this process (OP115, for tests and checks). */
  openStreamUsers(): number {
    return this.streams.size;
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
      const shown = await this.notTakenBack(m, userId);
      const where: Record<string, unknown> = { userId, isArchived: false, eventKey: appKey, ...shown };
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
      const unreadCount = await repo.count({ where: { userId, isArchived: false, isRead: false, eventKey: appKey, ...shown } });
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
      const unreadCount = await repo.count({ where: { userId, isArchived: false, isRead: false, eventKey: await this.appKeyFilter(m, app), ...(await this.notTakenBack(m, userId)) } });
      return { id: n.id, is_read: true, read_at: n.readAt!.toISOString(), unread_count: unreadCount };
    });
  }

  async markAllRead(userId: string, app: NoticeApp = 'learner') {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(Notification);
      const now = new Date();
      const res = await repo.update(
        { userId, isArchived: false, isRead: false, eventKey: await this.appKeyFilter(m, app), ...(await this.notTakenBack(m, userId)) },
        { isRead: true, readAt: now },
      );
      return { marked_read_count: res.affected ?? 0, unread_count: 0 };
    });
  }

  /**
   * SW69: leaves out the notices of a course the ticks took back (SW67). They are kept and show again
   * when the course is given again. A notice names its enrolment, its quiz attempt or only links to it.
   */
  private async notTakenBack(m: EntityManager, userId: string): Promise<{ id?: FindOperator<string> }> {
    const rows = (await m.query(
      `SELECT n.id FROM notifications n
        WHERE n.user_id = $1 AND n.is_archived = false AND EXISTS (
          SELECT 1 FROM enrolments e WHERE e.user_id = n.user_id AND ${TAKEN_BACK_SQL}
             AND (e.id::text IN (n.metadata->>'enrolment_id', n.metadata->>'new_enrolment_id')
                  OR n.action_url LIKE '/courses/' || e.id::text || '%'
                  OR EXISTS (SELECT 1 FROM quiz_attempts qa WHERE qa.enrolment_id = e.id AND qa.id::text = n.metadata->>'attempt_id')))`,
      [userId],
    )) as { id: string }[];
    return rows.length ? { id: Not(In(rows.map((r) => r.id))) } : {};
  }

  /** The app a notice type belongs to, from the cached catalog (unknown types count as learner). */
  appOf(eventKey: string): NoticeApp {
    return this.catalog?.adminKeys.has(eventKey) ? 'admin' : 'learner';
  }

  /** Where-clause for one app's notices; refreshes the admin types from the catalog when stale. */
  private async loadCatalog(m: EntityManager) {
    if (!this.catalog || Date.now() - this.catalog.at > APP_KEYS_TTL_MS) {
      const rows = (await m.query(
        `SELECT event_key, default_recipient, is_mandatory FROM public.notification_event_types`,
      )) as { event_key: string; default_recipient: string; is_mandatory: boolean }[];
      this.catalog = {
        adminKeys: new Set(rows.filter((r) => ADMIN_RECIPIENTS.includes(r.default_recipient)).map((r) => r.event_key)),
        mandatory: new Set(rows.filter((r) => r.is_mandatory).map((r) => r.event_key)),
        recipients: new Map(rows.map((r) => [r.event_key, r.default_recipient])),
        at: Date.now(),
      };
    }
    return this.catalog;
  }

  private async appKeyFilter(m: EntityManager, app: NoticeApp) {
    const keys = [...(await this.loadCatalog(m)).adminKeys];
    if (!keys.length) keys.push('__none__'); // IN () is not valid SQL
    return app === 'admin' ? In(keys) : Not(In(keys));
  }

  // ---- workspace settings (LF15) -------------------------------------------

  /** The notice types the app sends, with the workspace's on/off for each (no saved row = on). */
  async listSettings() {
    return this.tenantDb.runInTenant(async (m) => {
      const cat = await this.loadCatalog(m);
      const saved = (await m.query(`SELECT event_key, in_app_enabled FROM tenant_notification_settings`)) as { event_key: string; in_app_enabled: boolean }[];
      const on = new Map(saved.map((r) => [r.event_key, r.in_app_enabled]));
      const items = Object.entries(SENT_NOTICES).map(([key, n]) => {
        const mandatory = cat.mandatory.has(key);
        return {
          event_key: key,
          label: n.label,
          description: n.description,
          audience: this.appOf(key),
          mandatory,
          in_app_enabled: mandatory ? true : (on.get(key) ?? true),
        };
      });
      return { items };
    });
  }

  /** Switch one type on or off for the whole workspace. Mandatory types stay on. */
  async setSetting(eventKey: string, enabled: boolean, actorId: string) {
    if (!SENT_NOTICES[eventKey])
      throw new NotFoundException({ error: { code: 'not_found', message: 'Unknown notification type.' } });
    return this.tenantDb.runInTenant(async (m) => {
      if ((await this.loadCatalog(m)).mandatory.has(eventKey) && !enabled)
        throw new ConflictException({ error: { code: 'mandatory_notification', message: 'This notification is always sent and cannot be switched off.' } });
      await m.query(
        `INSERT INTO tenant_notification_settings (event_key, in_app_enabled, email_enabled, updated_at, updated_by)
         VALUES ($1, $2, false, now(), $3)
         ON CONFLICT (event_key) DO UPDATE SET in_app_enabled = EXCLUDED.in_app_enabled, updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [eventKey, enabled, actorId],
      );
      return { event_key: eventKey, in_app_enabled: enabled };
    });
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
