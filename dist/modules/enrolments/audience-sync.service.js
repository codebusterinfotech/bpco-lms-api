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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AudienceSyncService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AudienceSyncService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const async_context_1 = require("../../common/context/async-context");
const audit_service_1 = require("../../common/services/audit.service");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const notification_service_1 = require("../notifications/notification.service");
const taken_back_1 = require("./taken-back");
const HISTORY_ACTION = 'enrolment.audience_changed';
const HISTORY_MAX = 100;
const NAMES_ON_ROW = 50;
const TICKED = `course_designations cd
  JOIN user_places up ON up.designation_id = cd.designation_id
  JOIN users tu ON tu.id = up.user_id
  JOIN courses tc ON tc.id = cd.course_id AND (cardinality(tc.audience_genders) = 2 OR tu.gender = tc.audience_genders[1])`;
let AudienceSyncService = AudienceSyncService_1 = class AudienceSyncService {
    tenantDb;
    notifications;
    audit;
    tenantRepo;
    logger = new common_1.Logger(AudienceSyncService_1.name);
    running = false;
    constructor(tenantDb, notifications, audit, tenantRepo) {
        this.tenantDb = tenantDb;
        this.notifications = notifications;
        this.audit = audit;
        this.tenantRepo = tenantRepo;
    }
    async sync(m, scope = {}, ticks) {
        const only = [scope.courseId ?? null, scope.userId ?? null];
        const removed = this.rowsOf(await m.query(`DELETE FROM enrolments e USING courses c
          WHERE c.id = e.course_id AND c.status = 'published'
            AND e.source_type = 'audience' AND e.status = 'active' AND e.started_at IS NULL AND e.last_accessed_at IS NULL
            AND ($1::uuid IS NULL OR e.course_id = $1) AND ($2::uuid IS NULL OR e.user_id = $2)
            AND NOT EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = e.course_id AND up.user_id = e.user_id)
          RETURNING e.id, e.course_id, e.user_id`, only));
        removed.push(...this.rowsOf(await m.query(`UPDATE enrolments e SET status = 'cancelled', cancelled_at = now(), cancelled_by = NULL, is_overdue = false, overdue_flagged_at = NULL
             FROM courses c
            WHERE c.id = e.course_id AND c.status = 'published' AND e.source_type = 'audience' AND e.status <> 'cancelled'
              AND ($1::uuid IS NULL OR e.course_id = $1) AND ($2::uuid IS NULL OR e.user_id = $2)
              AND NOT EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = e.course_id AND up.user_id = e.user_id)
            RETURNING e.id, e.course_id, e.user_id`, only)));
        if (removed.length)
            await m.query(`DELETE FROM notifications WHERE event_key = 'enrolment_created' AND read_at IS NULL AND metadata->>'enrolment_id' = ANY($1::text[])`, [
                removed.map((r) => r.id),
            ]);
        const back = this.rowsOf(await m.query(`UPDATE enrolments e SET status = CASE WHEN e.completed_at IS NULL THEN 'active' ELSE 'completed' END, cancelled_at = NULL
           FROM courses c, users u
          WHERE c.id = e.course_id AND c.status = 'published' AND c.deleted_at IS NULL
            AND u.id = e.user_id AND u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite')
            AND ${taken_back_1.TAKEN_BACK_SQL}
            AND ($1::uuid IS NULL OR e.course_id = $1) AND ($2::uuid IS NULL OR e.user_id = $2)
            AND EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = e.course_id AND up.user_id = e.user_id)
            AND NOT EXISTS (SELECT 1 FROM enrolments o WHERE o.course_id = e.course_id AND o.user_id = e.user_id AND o.id <> e.id)
          RETURNING e.id, e.course_id, e.user_id`, only));
        const added = this.rowsOf(await m.query(`INSERT INTO enrolments (course_id, user_id, source_type, enrolled_by, status, due_date, total_required_lessons)
         SELECT c.id, u.id, 'audience', $3::uuid, 'active', now() + make_interval(days => c.default_due_date_offset_days),
                (SELECT count(*) FROM lessons l WHERE l.course_id = c.id AND l.is_required AND l.deleted_at IS NULL)::int
           FROM courses c CROSS JOIN users u
          WHERE c.status = 'published' AND c.deleted_at IS NULL
            AND u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite')
            AND ($1::uuid IS NULL OR c.id = $1) AND ($2::uuid IS NULL OR u.id = $2)
            AND EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = c.id AND up.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.course_id = c.id AND e.user_id = u.id)
         ON CONFLICT DO NOTHING
         RETURNING id, course_id, user_id`, [...only, async_context_1.requestContext.getStore()?.userId ?? null]));
        added.push(...back);
        const changed = new Set([...added, ...removed].map((r) => r.course_id));
        const ticksChanged = !!scope.courseId && !!ticks && ticks.ticked.length + ticks.unticked.length > 0;
        if (ticksChanged)
            changed.add(scope.courseId);
        for (const courseId of changed) {
            const mine = added.filter((r) => r.course_id === courseId);
            const gone = removed.filter((r) => r.course_id === courseId);
            const [course] = await m.query(`SELECT title FROM courses WHERE id = $1`, [courseId]);
            await m.query(`UPDATE courses SET enrolment_count = GREATEST(0, enrolment_count + $2) WHERE id = $1`, [courseId, mine.length - gone.length]);
            for (const e of mine)
                await this.notifications.create(m, {
                    userId: e.user_id,
                    eventKey: 'enrolment_created',
                    title: 'New course assigned',
                    body: `You've been enrolled in ${course.title}.`,
                    icon: 'book-open',
                    actionUrl: `/courses/${e.id}`,
                    actionLabel: 'Start course',
                    metadata: { course_id: courseId, enrolment_id: e.id },
                });
            await this.audit.logWith(m, {
                action: HISTORY_ACTION,
                category: 'enrolment',
                entityType: 'course',
                entityId: courseId,
                entityLabel: course.title,
                details: {
                    ...(ticksChanged && ticks.ticked.length ? { ticked: ticks.ticked.join(', ') } : {}),
                    ...(ticksChanged && ticks.unticked.length ? { unticked: ticks.unticked.join(', ') } : {}),
                    enrolled: mine.length,
                    taken_back: gone.length,
                    ...(mine.length ? { learners: await this.names(m, mine) } : {}),
                    ...(gone.length ? { taken_back_from: await this.names(m, gone) } : {}),
                },
            });
        }
        return { added: added.length, removed: removed.length };
    }
    history(courseId) {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await m.query(`SELECT a.id, a.created_at, u.name AS by, a.details
           FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.entity_type = 'course' AND a.entity_id = $1 AND a.action = $2
          ORDER BY a.created_at DESC, a.id LIMIT ${HISTORY_MAX}`, [courseId, HISTORY_ACTION]);
            const text = (v) => (typeof v === 'string' && v ? v : null);
            return {
                items: rows.map((r) => ({
                    id: r.id,
                    at: new Date(r.created_at).toISOString(),
                    by: r.by,
                    ticked: text(r.details?.ticked),
                    unticked: text(r.details?.unticked),
                    given: Number(r.details?.enrolled ?? 0),
                    given_to: text(r.details?.learners),
                    taken_back: Number(r.details?.taken_back ?? 0),
                    taken_back_from: text(r.details?.taken_back_from),
                })),
            };
        });
    }
    async syncAll() {
        if (this.running)
            return;
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                try {
                    const r = await this.syncTenant(tenant.schemaName);
                    if (r.added || r.removed)
                        this.logger.log(`[${tenant.subdomain}] audience: ${r.added} enrolled, ${r.removed} taken back`);
                }
                catch (err) {
                    this.logger.error(`[${tenant.subdomain}] audience run failed: ${err.message}`);
                }
            }
        }
        finally {
            this.running = false;
        }
    }
    syncTenant(schema) {
        return this.tenantDb.runInSchema(schema, (m) => this.sync(m));
    }
    async names(m, rows) {
        const some = rows.slice(0, NAMES_ON_ROW).map((r) => r.user_id);
        const found = await m.query(`SELECT name FROM users WHERE id = ANY($1::uuid[]) ORDER BY lower(name)`, [some]);
        return found.map((r) => r.name).join(', ') + (rows.length > NAMES_ON_ROW ? ` and ${rows.length - NAMES_ON_ROW} more` : '');
    }
    rowsOf(result) {
        if (!Array.isArray(result))
            return [];
        return (Array.isArray(result[0]) ? result[0] : result);
    }
};
exports.AudienceSyncService = AudienceSyncService;
__decorate([
    (0, schedule_1.Cron)('20 * * * *', { name: 'course-audience-sync' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AudienceSyncService.prototype, "syncAll", null);
exports.AudienceSyncService = AudienceSyncService = AudienceSyncService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(3, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        notification_service_1.NotificationService,
        audit_service_1.AuditService,
        typeorm_2.Repository])
], AudienceSyncService);
//# sourceMappingURL=audience-sync.service.js.map