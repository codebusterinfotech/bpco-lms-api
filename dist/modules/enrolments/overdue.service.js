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
var OverdueService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.OverdueService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
let OverdueService = OverdueService_1 = class OverdueService {
    tenantDb;
    tenantRepo;
    logger = new common_1.Logger(OverdueService_1.name);
    running = false;
    constructor(tenantDb, tenantRepo) {
        this.tenantDb = tenantDb;
        this.tenantRepo = tenantRepo;
    }
    async syncAll() {
        if (this.running) {
            this.logger.warn('Previous overdue run still in progress: skipping this tick.');
            return;
        }
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                try {
                    const { flagged, cleared } = await this.syncTenant(tenant.schemaName);
                    if (flagged || cleared)
                        this.logger.log(`[${tenant.subdomain}] overdue: ${flagged} flagged, ${cleared} cleared`);
                }
                catch (err) {
                    this.logger.error(`[${tenant.subdomain}] overdue run failed: ${err.message}`);
                }
            }
        }
        finally {
            this.running = false;
        }
    }
    async syncTenant(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => {
            const flagged = await m.query(`UPDATE enrolments SET is_overdue = true, overdue_flagged_at = now(), updated_at = now()
          WHERE is_overdue = false AND status = 'active' AND due_date < now()
          RETURNING id`);
            const cleared = await m.query(`UPDATE enrolments SET is_overdue = false, overdue_flagged_at = NULL, updated_at = now()
          WHERE is_overdue = true AND (status <> 'active' OR due_date IS NULL OR due_date >= now())
          RETURNING id`);
            return { flagged: this.rowCount(flagged), cleared: this.rowCount(cleared) };
        });
    }
    rowCount(result) {
        if (!Array.isArray(result))
            return 0;
        return Array.isArray(result[0]) ? result[0].length : result.length;
    }
};
exports.OverdueService = OverdueService;
__decorate([
    (0, schedule_1.Cron)('5 * * * *', { name: 'enrolment-overdue-sync' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OverdueService.prototype, "syncAll", null);
exports.OverdueService = OverdueService = OverdueService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        typeorm_2.Repository])
], OverdueService);
//# sourceMappingURL=overdue.service.js.map