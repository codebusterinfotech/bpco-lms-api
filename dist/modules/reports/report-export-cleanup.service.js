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
var ReportExportCleanupService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportExportCleanupService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const fs_1 = require("fs");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
let ReportExportCleanupService = ReportExportCleanupService_1 = class ReportExportCleanupService {
    tenantDb;
    logger = new common_1.Logger(ReportExportCleanupService_1.name);
    running = false;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async run() {
        if (this.running)
            return { deleted: 0, failed: 0 };
        this.running = true;
        const totals = { deleted: 0, failed: 0 };
        try {
            const tenants = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT schema_name, subdomain FROM public.tenants WHERE deleted_at IS NULL AND schema_name IS NOT NULL`));
            for (const t of tenants) {
                try {
                    const r = await this.cleanTenant(t.schema_name);
                    totals.deleted += r.deleted;
                    totals.failed += r.failed;
                    if (r.deleted || r.failed)
                        this.logger.log(`[${t.subdomain}] export cleanup: ${r.deleted} deleted, ${r.failed} failed`);
                }
                catch (err) {
                    this.logger.error(`[${t.subdomain}] export cleanup failed: ${err.message}`);
                }
            }
        }
        finally {
            this.running = false;
        }
        return totals;
    }
    async cleanTenant(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => {
            const rows = await m.query(`SELECT id, file_path FROM report_exports WHERE file_path IS NOT NULL AND expires_at < now()`);
            const out = { deleted: 0, failed: 0 };
            for (const row of rows) {
                try {
                    await fs_1.promises.unlink(row.file_path);
                }
                catch (err) {
                    if (err.code !== 'ENOENT') {
                        out.failed++;
                        continue;
                    }
                }
                await m.query(`UPDATE report_exports SET status='expired', file_path=NULL WHERE id=$1`, [row.id]);
                out.deleted++;
            }
            return out;
        });
    }
};
exports.ReportExportCleanupService = ReportExportCleanupService;
__decorate([
    (0, schedule_1.Cron)('50 3 * * *', { name: 'report-export-cleanup' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], ReportExportCleanupService.prototype, "run", null);
exports.ReportExportCleanupService = ReportExportCleanupService = ReportExportCleanupService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], ReportExportCleanupService);
//# sourceMappingURL=report-export-cleanup.service.js.map