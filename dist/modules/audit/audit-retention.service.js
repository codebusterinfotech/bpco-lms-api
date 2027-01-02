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
var AuditRetentionService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditRetentionService = exports.AUDIT_KEEP = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
exports.AUDIT_KEEP = {
    changesMonths: 24,
    signInsMonths: 12,
    platformSignInsMonths: 12,
};
let AuditRetentionService = AuditRetentionService_1 = class AuditRetentionService {
    tenantDb;
    logger = new common_1.Logger(AuditRetentionService_1.name);
    running = false;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        const totals = { changes: 0, signIns: 0, platform: 0 };
        if (this.running)
            return totals;
        this.running = true;
        try {
            const schemas = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT t.schema_name FROM public.tenants t
             JOIN information_schema.schemata s ON s.schema_name = t.schema_name`));
            for (const { schema_name: schema } of schemas) {
                try {
                    const { changes, signIns } = await this.cleanWorkspace(schema);
                    totals.changes += changes;
                    totals.signIns += signIns;
                }
                catch (err) {
                    this.logger.error(`[${schema}] audit retention failed: ${err.message}`);
                }
            }
            totals.platform = await this.tenantDb.runInSchema('public', async (m) => this.deleted(await m.query(`DELETE FROM public.platform_sign_in_events WHERE occurred_at < now() - make_interval(months => $1)`, [exports.AUDIT_KEEP.platformSignInsMonths])));
            if (totals.changes || totals.signIns || totals.platform) {
                this.logger.log(`Audit retention: ${totals.changes} change rows, ${totals.signIns} sign-in rows, ${totals.platform} platform rows removed`);
            }
        }
        finally {
            this.running = false;
        }
        return totals;
    }
    async cleanWorkspace(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => ({
            changes: this.deleted(await m.query(`DELETE FROM audit_logs WHERE created_at < now() - make_interval(months => $1)`, [exports.AUDIT_KEEP.changesMonths])),
            signIns: this.deleted(await m.query(`DELETE FROM sign_in_events WHERE occurred_at < now() - make_interval(months => $1)`, [exports.AUDIT_KEEP.signInsMonths])),
        }));
    }
    deleted(result) {
        return Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
    }
};
exports.AuditRetentionService = AuditRetentionService;
__decorate([
    (0, schedule_1.Cron)('40 3 * * *', { name: 'audit-retention' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AuditRetentionService.prototype, "run", null);
exports.AuditRetentionService = AuditRetentionService = AuditRetentionService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], AuditRetentionService);
//# sourceMappingURL=audit-retention.service.js.map