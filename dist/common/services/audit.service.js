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
var AuditService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditService = void 0;
exports.mainRole = mainRole;
const common_1 = require("@nestjs/common");
const net_1 = require("net");
const async_context_1 = require("../context/async-context");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const ROLE_ORDER = ['tenant_admin', 'instructor', 'manager', 'learner'];
function mainRole(roles, userId) {
    const found = ROLE_ORDER.find((r) => roles?.includes(r));
    if (found)
        return found;
    return userId ? null : 'system';
}
const ITEM_OF = {
    course: `SELECT id AS course_id, title FROM courses WHERE id = $1`,
    module: `SELECT course_id, title FROM modules WHERE id = $1`,
    lesson: `SELECT course_id, title FROM lessons WHERE id = $1`,
    quiz: `SELECT course_id, title FROM quizzes WHERE id = $1`,
    certificate: `SELECT course_id, NULL AS title FROM certificates WHERE id = $1`,
    enrolment: `SELECT course_id, NULL AS title FROM enrolments WHERE id = $1`,
};
let AuditService = AuditService_1 = class AuditService {
    tenantDb;
    logger = new common_1.Logger(AuditService_1.name);
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async log(entry) {
        try {
            await this.tenantDb.runInTenant((m) => this.insert(m, entry));
        }
        catch (err) {
            this.logger.error(`audit write failed: ${err.message}`);
        }
    }
    async logInSchema(schema, entry) {
        try {
            await this.tenantDb.runInSchema(schema, (m) => this.insert(m, entry));
        }
        catch (err) {
            this.logger.error(`audit write failed: ${err.message}`);
        }
    }
    async logWith(manager, entry) {
        try {
            await this.insert(manager, entry);
        }
        catch (err) {
            this.logger.error(`audit write failed: ${err.message}`);
        }
    }
    async insert(manager, e) {
        const ctx = async_context_1.requestContext.getStore() ?? { requestId: 'none' };
        const item = await this.itemOf(manager, e);
        const courseId = e.courseId !== undefined ? e.courseId : item.courseId;
        await manager.query(`INSERT INTO audit_logs
         (user_id, actor_label, action, category, entity_type, entity_id, entity_label, before_value, after_value, details, ip_address, user_agent, actor_role, course_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [
            ctx.userId ?? null,
            e.actorLabel ?? null,
            e.action,
            e.category,
            e.entityType ?? null,
            e.entityId ?? null,
            e.entityLabel ?? item.title,
            e.before ? JSON.stringify(e.before) : null,
            e.after ? JSON.stringify(e.after) : null,
            e.details ? JSON.stringify(e.details) : null,
            ctx.ip && (0, net_1.isIP)(ctx.ip) ? ctx.ip : null,
            ctx.userAgent?.slice(0, 500) ?? null,
            e.actorRole ?? mainRole(ctx.roles, ctx.userId),
            courseId,
        ]);
    }
    async itemOf(manager, e) {
        const none = { courseId: null, title: null };
        if (!e.entityId || (e.courseId !== undefined && e.entityLabel))
            return none;
        const sql = e.entityType ? ITEM_OF[e.entityType] : undefined;
        if (!sql)
            return none;
        const [row] = (await manager.query(sql, [e.entityId]));
        return { courseId: row?.course_id ?? (e.entityType === 'course' ? e.entityId : null), title: row?.title ?? null };
    }
};
exports.AuditService = AuditService;
exports.AuditService = AuditService = AuditService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], AuditService);
//# sourceMappingURL=audit.service.js.map