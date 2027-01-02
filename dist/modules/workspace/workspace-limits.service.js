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
var WorkspaceLimitsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspaceLimitsService = exports.USERS_HOLDING_A_PLACE_SQL = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const async_context_1 = require("../../common/context/async-context");
const mail_service_1 = require("../../common/services/mail.service");
const mail_templates_1 = require("../../common/services/mail-templates");
const workspace_status_1 = require("../../common/workspace-status");
const identity_service_1 = require("../../database/identity/identity.service");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const course_storage_1 = require("../courses/services/course-storage");
const GB = 1024 ** 3;
const WARN_AT = 0.9;
const COUNTED_STATUSES = `('active','pending_invite','locked')`;
exports.USERS_HOLDING_A_PLACE_SQL = `SELECT count(*)::int AS n FROM users WHERE deleted_at IS NULL AND status IN ${COUNTED_STATUSES}`;
let WorkspaceLimitsService = WorkspaceLimitsService_1 = class WorkspaceLimitsService {
    tenants;
    tenantDb;
    identities;
    mail;
    logger = new common_1.Logger(WorkspaceLimitsService_1.name);
    constructor(tenants, tenantDb, identities, mail) {
        this.tenants = tenants;
        this.tenantDb = tenantDb;
        this.identities = identities;
        this.mail = mail;
    }
    async tenant() {
        return (await this.tenants.findOne({ where: { id: (0, async_context_1.getContext)().tenantId } }));
    }
    async usersUsed(m) {
        const sql = exports.USERS_HOLDING_A_PLACE_SQL;
        const [row] = m ? await m.query(sql) : await this.tenantDb.runInTenant((mm) => mm.query(sql));
        return Number(row.n);
    }
    async storageUsed(m) {
        const sql = course_storage_1.WORKSPACE_STORAGE_SQL;
        const [row] = m ? await m.query(sql) : await this.tenantDb.runInTenant((mm) => mm.query(sql));
        return Number(row.b);
    }
    async usage() {
        const t = await this.tenant();
        return {
            users: { used: await this.usersUsed(), max: t.maxUsers ?? null },
            storage: { usedBytes: await this.storageUsed(), maxBytes: t.storageGb ? t.storageGb * GB : null },
        };
    }
    async roomForUsers(count = 1, m) {
        const max = (await this.tenant()).maxUsers;
        if (!max)
            return true;
        return (await this.usersUsed(m)) + count <= max;
    }
    async assertRoomForUsers(count = 1, m) {
        if (await this.roomForUsers(count, m))
            return;
        throw new common_1.ConflictException({ code: 'USER_LIMIT_REACHED', message: await this.userLimitMessage() });
    }
    async userLimitMessage() {
        const max = (await this.tenant()).maxUsers;
        return `Your plan allows ${max} ${max === 1 ? 'user' : 'users'}. Upgrade your plan, or deactivate someone you no longer need.`;
    }
    async assertRoomForBytes(bytes) {
        const gb = (await this.tenant()).storageGb;
        if (!gb)
            return;
        const used = await this.storageUsed();
        if (used + Math.max(0, bytes) <= gb * GB)
            return;
        const usedGb = Math.round((used / GB) * 10) / 10;
        throw new common_1.ConflictException({
            code: 'STORAGE_FULL',
            message: `Storage is full: ${usedGb} GB of ${gb} GB used. Upgrade your plan or delete old content.`,
            details: { usedBytes: used, maxBytes: gb * GB },
        });
    }
    async featureOn(name) {
        return ((await this.tenant()).features ?? {})[name] !== false;
    }
    async checkWarning(kind) {
        try {
            const t = await this.tenant();
            const max = kind === 'users' ? t.maxUsers : t.storageGb ? t.storageGb * GB : null;
            if (!max)
                return;
            const used = kind === 'users' ? await this.usersUsed() : await this.storageUsed();
            const col = kind === 'users' ? 'users_warned_at' : 'storage_warned_at';
            const warnedAt = kind === 'users' ? t.usersWarnedAt : t.storageWarnedAt;
            if (used < max * WARN_AT) {
                if (warnedAt)
                    await this.tenants.query(`UPDATE public.tenants SET ${col} = NULL WHERE id = $1`, [t.id]);
                return;
            }
            if (warnedAt)
                return;
            await this.tenants.query(`UPDATE public.tenants SET ${col} = now() WHERE id = $1`, [t.id]);
            const emails = await this.identities.workspaceAdminEmails(t.schemaName, '00000000-0000-0000-0000-000000000000');
            const text = kind === 'users'
                ? `${used} of ${max} users`
                : `${Math.round((used / GB) * 10) / 10} GB of ${t.storageGb} GB storage`;
            for (const to of emails)
                await this.mail.send({ to, ...(0, mail_templates_1.limitWarningMail)(t.name, text, (0, workspace_status_1.billingUrl)()) });
        }
        catch (err) {
            this.logger.warn(`limit warning check failed: ${err.message}`);
        }
    }
};
exports.WorkspaceLimitsService = WorkspaceLimitsService;
exports.WorkspaceLimitsService = WorkspaceLimitsService = WorkspaceLimitsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        tenant_data_source_factory_1.TenantDataSourceService,
        identity_service_1.IdentityService,
        mail_service_1.MailService])
], WorkspaceLimitsService);
//# sourceMappingURL=workspace-limits.service.js.map