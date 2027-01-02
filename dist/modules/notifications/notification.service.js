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
exports.NotificationService = void 0;
const common_1 = require("@nestjs/common");
const taken_back_1 = require("../enrolments/taken-back");
const sent_notices_1 = require("./sent-notices");
const typeorm_1 = require("typeorm");
const rxjs_1 = require("rxjs");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const notification_entity_1 = require("../../entities/tenant/notification.entity");
const ADMIN_RECIPIENTS = ['tenant_admin', 'all_tenant_admins', 'manager'];
const APP_KEYS_TTL_MS = 5 * 60_000;
const streamKey = (schema, userId) => `${schema}:${userId}`;
let NotificationService = class NotificationService {
    tenantDb;
    streams = new Map();
    catalog = null;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async create(m, input) {
        const mandatory = !!input.mandatory || (await this.loadCatalog(m)).mandatory.has(input.eventKey);
        if (!mandatory) {
            const ws = await m.query(`SELECT in_app_enabled FROM tenant_notification_settings WHERE event_key = $1 LIMIT 1`, [input.eventKey]);
            if (ws.length && ws[0].in_app_enabled === false)
                return null;
        }
        if (!mandatory) {
            const pref = await m.query(`SELECT in_app_enabled FROM user_notification_preferences
         WHERE user_id = $1 AND event_key = $2 LIMIT 1`, [input.userId, input.eventKey]);
            if (pref.length && pref[0].in_app_enabled === false)
                return null;
        }
        const repo = m.getRepository(notification_entity_1.Notification);
        const row = await repo.save(repo.create({
            userId: input.userId,
            eventKey: input.eventKey,
            title: input.title,
            body: input.body,
            icon: input.icon ?? null,
            priority: input.priority ?? 'normal',
            actionUrl: input.actionUrl ?? null,
            actionLabel: input.actionLabel ?? null,
            metadata: input.metadata ?? {},
        }));
        const [{ s }] = (await m.query(`SELECT current_schema() AS s`));
        this.publish(s, row);
        return row;
    }
    publish(schema, n) {
        const subject = this.streams.get(streamKey(schema, n.userId));
        if (!subject)
            return;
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
    subscribe(schema, userId) {
        const key = streamKey(schema, userId);
        return new rxjs_1.Observable((sub) => {
            let subject = this.streams.get(key);
            if (!subject) {
                subject = new rxjs_1.Subject();
                this.streams.set(key, subject);
            }
            const inner = subject.subscribe(sub);
            return () => {
                inner.unsubscribe();
                if (!subject.observed && this.streams.get(key) === subject)
                    this.streams.delete(key);
            };
        });
    }
    openStreamUsers() {
        return this.streams.size;
    }
    async list(userId, q, app = 'learner') {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(notification_entity_1.Notification);
            const page = Math.max(1, q.page ?? 1);
            const pageSize = Math.min(100, Math.max(1, q.page_size ?? 25));
            const appKey = await this.appKeyFilter(m, app);
            const shown = await this.notTakenBack(m, userId);
            const where = { userId, isArchived: false, eventKey: appKey, ...shown };
            if (q.unread_only)
                where.isRead = false;
            if (q.event_keys?.length) {
                const own = q.event_keys.filter((k) => this.appOf(k) === app);
                where.eventKey = (0, typeorm_1.In)(own.length ? own : ['__none__']);
            }
            if (q.since) {
                const since = new Date(q.since);
                if (!isNaN(since.getTime()))
                    where.createdAt = (0, typeorm_1.MoreThan)(since);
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
    async markRead(userId, id, app = 'learner') {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(notification_entity_1.Notification);
            const n = await repo.findOne({ where: { id } });
            if (!n)
                throw new common_1.NotFoundException({ error: { code: 'not_found', message: 'Notification not found.' } });
            if (n.userId !== userId)
                throw new common_1.NotFoundException({ error: { code: 'not_found', message: 'Notification not found.' } });
            if (!n.isRead) {
                n.isRead = true;
                n.readAt = new Date();
                await repo.save(n);
            }
            const unreadCount = await repo.count({ where: { userId, isArchived: false, isRead: false, eventKey: await this.appKeyFilter(m, app), ...(await this.notTakenBack(m, userId)) } });
            return { id: n.id, is_read: true, read_at: n.readAt.toISOString(), unread_count: unreadCount };
        });
    }
    async markAllRead(userId, app = 'learner') {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(notification_entity_1.Notification);
            const now = new Date();
            const res = await repo.update({ userId, isArchived: false, isRead: false, eventKey: await this.appKeyFilter(m, app), ...(await this.notTakenBack(m, userId)) }, { isRead: true, readAt: now });
            return { marked_read_count: res.affected ?? 0, unread_count: 0 };
        });
    }
    async notTakenBack(m, userId) {
        const rows = (await m.query(`SELECT n.id FROM notifications n
        WHERE n.user_id = $1 AND n.is_archived = false AND EXISTS (
          SELECT 1 FROM enrolments e WHERE e.user_id = n.user_id AND ${taken_back_1.TAKEN_BACK_SQL}
             AND (e.id::text IN (n.metadata->>'enrolment_id', n.metadata->>'new_enrolment_id')
                  OR n.action_url LIKE '/courses/' || e.id::text || '%'
                  OR EXISTS (SELECT 1 FROM quiz_attempts qa WHERE qa.enrolment_id = e.id AND qa.id::text = n.metadata->>'attempt_id')))`, [userId]));
        return rows.length ? { id: (0, typeorm_1.Not)((0, typeorm_1.In)(rows.map((r) => r.id))) } : {};
    }
    appOf(eventKey) {
        return this.catalog?.adminKeys.has(eventKey) ? 'admin' : 'learner';
    }
    async loadCatalog(m) {
        if (!this.catalog || Date.now() - this.catalog.at > APP_KEYS_TTL_MS) {
            const rows = (await m.query(`SELECT event_key, default_recipient, is_mandatory FROM public.notification_event_types`));
            this.catalog = {
                adminKeys: new Set(rows.filter((r) => ADMIN_RECIPIENTS.includes(r.default_recipient)).map((r) => r.event_key)),
                mandatory: new Set(rows.filter((r) => r.is_mandatory).map((r) => r.event_key)),
                recipients: new Map(rows.map((r) => [r.event_key, r.default_recipient])),
                at: Date.now(),
            };
        }
        return this.catalog;
    }
    async appKeyFilter(m, app) {
        const keys = [...(await this.loadCatalog(m)).adminKeys];
        if (!keys.length)
            keys.push('__none__');
        return app === 'admin' ? (0, typeorm_1.In)(keys) : (0, typeorm_1.Not)((0, typeorm_1.In)(keys));
    }
    async listSettings() {
        return this.tenantDb.runInTenant(async (m) => {
            const cat = await this.loadCatalog(m);
            const saved = (await m.query(`SELECT event_key, in_app_enabled FROM tenant_notification_settings`));
            const on = new Map(saved.map((r) => [r.event_key, r.in_app_enabled]));
            const items = Object.entries(sent_notices_1.SENT_NOTICES).map(([key, n]) => {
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
    async setSetting(eventKey, enabled, actorId) {
        if (!sent_notices_1.SENT_NOTICES[eventKey])
            throw new common_1.NotFoundException({ error: { code: 'not_found', message: 'Unknown notification type.' } });
        return this.tenantDb.runInTenant(async (m) => {
            if ((await this.loadCatalog(m)).mandatory.has(eventKey) && !enabled)
                throw new common_1.ConflictException({ error: { code: 'mandatory_notification', message: 'This notification is always sent and cannot be switched off.' } });
            await m.query(`INSERT INTO tenant_notification_settings (event_key, in_app_enabled, email_enabled, updated_at, updated_by)
         VALUES ($1, $2, false, now(), $3)
         ON CONFLICT (event_key) DO UPDATE SET in_app_enabled = EXCLUDED.in_app_enabled, updated_at = now(), updated_by = EXCLUDED.updated_by`, [eventKey, enabled, actorId]);
            return { event_key: eventKey, in_app_enabled: enabled };
        });
    }
    toDto(n) {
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
};
exports.NotificationService = NotificationService;
exports.NotificationService = NotificationService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], NotificationService);
//# sourceMappingURL=notification.service.js.map