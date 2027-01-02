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
exports.AuditLogsService = void 0;
exports.maskSecrets = maskSecrets;
const common_1 = require("@nestjs/common");
const async_context_1 = require("../../common/context/async-context");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const user_agent_1 = require("../../common/user-agent");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const scope_service_1 = require("../reports/scope.service");
const audit_logs_dto_1 = require("./audit-logs.dto");
const SECRET = /password|secret|token|api.?key|hash/i;
function maskSecrets(value) {
    if (Array.isArray(value))
        return value.map(maskSecrets);
    if (typeof value !== 'object' || value === null)
        return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) ? '••••••' : maskSecrets(v)]));
}
const like = (q) => `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`;
function whereBuilder() {
    const params = [];
    const where = [];
    return {
        params,
        add(sql, value) {
            params.push(value);
            where.push(sql(params.length));
        },
        clause: () => (where.length ? `WHERE ${where.join(' AND ')}` : ''),
    };
}
const pageOf = (q) => ({ page: q.page ?? 1, pageSize: q.page_size ?? 50 });
let AuditLogsService = class AuditLogsService {
    tenantDb;
    scope;
    constructor(tenantDb, scope) {
        this.tenantDb = tenantDb;
        this.scope = scope;
    }
    list(query, viewer) {
        return this.changes((0, async_context_1.getTenantSchemaOrThrow)(), query, viewer);
    }
    listSignIns(query, viewer) {
        return this.signIns((0, async_context_1.getTenantSchemaOrThrow)(), query, viewer);
    }
    async changes(schema, query, viewer) {
        const { page, pageSize } = pageOf(query);
        return this.tenantDb.runInSchema(schema, async (m) => {
            const w = whereBuilder();
            let scopeEmpty = false;
            const seesEmails = viewer === null || viewer.roles.includes('tenant_admin');
            if (viewer && !viewer.roles.includes('tenant_admin')) {
                if (!viewer.roles.includes('instructor'))
                    throw this.forbidden();
                const courses = await this.scope.instructorCourses(m, viewer.sub);
                scopeEmpty = courses.length === 0;
                w.add((n) => `a.course_id = ANY($${n}::uuid[])`, courses);
            }
            if (query.category)
                w.add((n) => `a.category = $${n}`, query.category);
            if (query.user_id)
                w.add((n) => `a.user_id = $${n}`, query.user_id);
            if (query.from)
                w.add((n) => `a.created_at >= $${n}::date`, query.from);
            if (query.to)
                w.add((n) => `a.created_at < $${n}::date + 1`, query.to);
            if (query.q?.trim()) {
                w.add((n) => `(a.action ILIKE $${n} OR a.entity_label ILIKE $${n} OR COALESCE(a.actor_label, u.name) ILIKE $${n})`, like(query.q));
            }
            const from = `FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN courses c ON c.id = a.course_id ${w.clause()}`;
            const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, w.params);
            const rows = await m.query(`SELECT a.id, a.action, a.category, a.entity_type, a.entity_id, a.entity_label, a.course_id,
                a.before_value, a.after_value, a.details, a.ip_address, a.user_agent, a.created_at,
                a.user_id, a.actor_role, COALESCE(a.actor_label, u.name) AS actor, u.email_enc AS actor_email_enc,
                c.title AS course_title
           ${from}
          ORDER BY a.created_at DESC, a.id
          LIMIT $${w.params.length + 1} OFFSET $${w.params.length + 2}`, [...w.params, pageSize, (page - 1) * pageSize]);
            return {
                data: rows.map(({ ip_address, user_agent, actor_email_enc, ...r }) => ({
                    ...r,
                    actor_email: actor_email_enc && seesEmails ? (0, email_crypto_1.decryptEmailSafe)(actor_email_enc) : null,
                    before_value: maskSecrets(r.before_value),
                    after_value: maskSecrets(r.after_value),
                    details: maskSecrets(r.details),
                    device: user_agent ? (0, user_agent_1.describeUserAgent)(user_agent) : null,
                    ...(viewer === null ? { ip_address } : {}),
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
                scope_empty: scopeEmpty,
            };
        });
    }
    async signIns(schema, query, viewer) {
        const { page, pageSize } = pageOf(query);
        return this.tenantDb.runInSchema(schema, async (m) => {
            const w = whereBuilder();
            let scopeEmpty = false;
            if (viewer && !viewer.roles.includes('tenant_admin')) {
                if (!viewer.roles.includes('manager'))
                    throw this.forbidden();
                const team = await this.scope.directReports(m, viewer.sub);
                scopeEmpty = team.length === 0;
                w.add((n) => `e.user_id = ANY($${n}::uuid[])`, team);
            }
            if (query.event)
                w.add((n) => `e.event = $${n}`, query.event);
            if (query.group)
                w.add((n) => `e.event = ANY($${n}::text[])`, audit_logs_dto_1.SIGN_IN_GROUPS[query.group]);
            if (query.result)
                w.add((n) => `e.result = $${n}`, query.result);
            if (query.user_id)
                w.add((n) => `e.user_id = $${n}`, query.user_id);
            if (query.from)
                w.add((n) => `e.occurred_at >= $${n}::date`, query.from);
            if (query.to)
                w.add((n) => `e.occurred_at < $${n}::date + 1`, query.to);
            if (query.q?.trim())
                w.add((n) => `(u.name ILIKE $${n} OR e.email_masked ILIKE $${n})`, like(query.q));
            const from = `FROM sign_in_events e LEFT JOIN users u ON u.id = e.user_id ${w.clause()}`;
            const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, w.params);
            const rows = await m.query(`SELECT e.id, e.occurred_at, e.user_id, u.name AS person, e.email_masked, e.event, e.result, e.reason,
                e.method, e.source, e.attempt_no, e.session_id, e.details, e.ip_address, e.user_agent,
                -- "What happened next": this wrong password or code locked the sign-in (the lock row
                -- is written right after the try, with no other try of the person in between).
                (e.result = 'failed' AND e.reason IN ('wrong_password', 'wrong_code') AND e.user_id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM sign_in_events l
                    WHERE l.user_id = e.user_id AND l.event = 'account_locked'
                      AND l.occurred_at >= e.occurred_at AND l.occurred_at < e.occurred_at + interval '5 seconds'
                      AND NOT EXISTS (
                        SELECT 1 FROM sign_in_events t
                         WHERE t.user_id = e.user_id AND t.result = 'failed' AND t.id <> e.id
                           AND t.occurred_at > e.occurred_at AND t.occurred_at < l.occurred_at))) AS locked_after
           ${from}
          ORDER BY e.occurred_at DESC, e.id
          LIMIT $${w.params.length + 1} OFFSET $${w.params.length + 2}`, [...w.params, pageSize, (page - 1) * pageSize]);
            return {
                data: rows.map(({ ip_address, user_agent, ...r }) => ({
                    ...r,
                    details: maskSecrets(r.details),
                    device: user_agent ? (0, user_agent_1.describeUserAgent)(user_agent) : null,
                    ...(viewer === null ? { ip_address } : {}),
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
                scope_empty: scopeEmpty,
            };
        });
    }
    async platformSignIns(query) {
        const { page, pageSize } = pageOf(query);
        return this.tenantDb.runInSchema('public', async (m) => {
            const w = whereBuilder();
            if (query.event)
                w.add((n) => `e.event = $${n}`, query.event);
            if (query.group)
                w.add((n) => `e.event = ANY($${n}::text[])`, audit_logs_dto_1.SIGN_IN_GROUPS[query.group]);
            if (query.result)
                w.add((n) => `e.result = $${n}`, query.result);
            if (query.from)
                w.add((n) => `e.occurred_at >= $${n}::date`, query.from);
            if (query.to)
                w.add((n) => `e.occurred_at < $${n}::date + 1`, query.to);
            if (query.q?.trim())
                w.add((n) => `e.email_masked ILIKE $${n}`, like(query.q));
            const from = `FROM public.platform_sign_in_events e ${w.clause()}`;
            const [{ total }] = await m.query(`SELECT count(*)::int AS total ${from}`, w.params);
            const rows = await m.query(`SELECT e.id, e.occurred_at, e.email_masked, e.event, e.result, e.reason, e.method, e.source,
                e.details, e.ip_address, e.user_agent
           ${from}
          ORDER BY e.occurred_at DESC, e.id
          LIMIT $${w.params.length + 1} OFFSET $${w.params.length + 2}`, [...w.params, pageSize, (page - 1) * pageSize]);
            return {
                data: rows.map(({ user_agent, ...r }) => ({ ...r, device: user_agent ? (0, user_agent_1.describeUserAgent)(user_agent) : null })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
            };
        });
    }
    forbidden() {
        return new common_1.ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot see this part of the audit log.' });
    }
};
exports.AuditLogsService = AuditLogsService;
exports.AuditLogsService = AuditLogsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        scope_service_1.ScopeService])
], AuditLogsService);
//# sourceMappingURL=audit-logs.service.js.map