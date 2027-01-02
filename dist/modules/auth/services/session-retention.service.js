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
var SessionRetentionService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SessionRetentionService = exports.SESSION_KEEP_DAYS = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
exports.SESSION_KEEP_DAYS = 90;
let SessionRetentionService = SessionRetentionService_1 = class SessionRetentionService {
    tenantDb;
    logger = new common_1.Logger(SessionRetentionService_1.name);
    running = false;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        const totals = { removed: 0 };
        if (this.running)
            return totals;
        this.running = true;
        try {
            const schemas = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT t.schema_name FROM public.tenants t
             JOIN information_schema.schemata s ON s.schema_name = t.schema_name`));
            for (const { schema_name: schema } of schemas) {
                try {
                    totals.removed += await this.cleanWorkspace(schema);
                }
                catch (err) {
                    this.logger.error(`[${schema}] session retention failed: ${err.message}`);
                }
            }
            if (totals.removed)
                this.logger.log(`Session retention: ${totals.removed} ended sessions removed`);
        }
        finally {
            this.running = false;
        }
        return totals;
    }
    async cleanWorkspace(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => this.deleted(await m.query(`DELETE FROM sessions WHERE LEAST(revoked_at, expires_at) < now() - make_interval(days => $1)`, [exports.SESSION_KEEP_DAYS])));
    }
    deleted(result) {
        return Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
    }
};
exports.SessionRetentionService = SessionRetentionService;
__decorate([
    (0, schedule_1.Cron)('35 3 * * *', { name: 'session-retention' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SessionRetentionService.prototype, "run", null);
exports.SessionRetentionService = SessionRetentionService = SessionRetentionService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], SessionRetentionService);
//# sourceMappingURL=session-retention.service.js.map