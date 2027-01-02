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
var BunnyCleanupService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyCleanupService = void 0;
exports.retryDelayMinutes = retryDelayMinutes;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const bunny_cleanup_queue_1 = require("../../../common/bunny-cleanup-queue");
const content_retention_1 = require("../../../common/content-retention");
const bunny_stream_service_1 = require("../../../common/services/bunny-stream.service");
const team_alert_service_1 = require("../../../common/services/team-alert.service");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const BATCH = 50;
const MAX_ATTEMPTS = 10;
function retryDelayMinutes(attempts) {
    return Math.min(15 * 2 ** Math.max(0, attempts - 1), 12 * 60);
}
let BunnyCleanupService = BunnyCleanupService_1 = class BunnyCleanupService {
    tenantDb;
    stream;
    alerts;
    tenantRepo;
    logger = new common_1.Logger(BunnyCleanupService_1.name);
    running = false;
    constructor(tenantDb, stream, alerts, tenantRepo) {
        this.tenantDb = tenantDb;
        this.stream = stream;
        this.alerts = alerts;
        this.tenantRepo = tenantRepo;
    }
    async run() {
        if (this.running || !this.stream.configured)
            return;
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const t of tenants) {
                if (!t.schemaName)
                    continue;
                try {
                    await this.sweepIn(t.schemaName);
                }
                catch (err) {
                    this.logger.error(`[${t.subdomain}] Bunny clean-up sweep failed: ${err.message}`);
                }
            }
            const r = await this.deleteDue();
            if (r.deleted || r.failed)
                this.logger.log(`Bunny clean-up: ${r.deleted} deleted, ${r.failed} failed, ${r.kept} kept`);
        }
        finally {
            this.running = false;
        }
    }
    async sweepIn(schema) {
        const rows = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT t.bunny_video_id AS id, t.lesson_id, (t.used_at IS NULL) AS abandoned
           FROM video_upload_tickets t
           LEFT JOIN lesson_video v ON v.lesson_id = t.lesson_id
          WHERE (v.video_provider_ref IS NULL OR v.video_provider_ref NOT LIKE '%' || t.bunny_video_id || '%')
            AND NOT EXISTS (SELECT 1 FROM public.bunny_video_cleanup c WHERE c.bunny_video_id = t.bunny_video_id AND c.state <> 'kept')
            AND (
              (t.used_at IS NULL AND t.issued_at < now() - make_interval(hours => $1))
              OR (t.used_at IS NOT NULL AND COALESCE(
                    (SELECT min(n.used_at) FROM video_upload_tickets n WHERE n.lesson_id = t.lesson_id AND n.used_at > t.used_at),
                    v.updated_at, t.used_at) < now() - make_interval(days => $2))
            )
          LIMIT 500`, [content_retention_1.ABANDONED_UPLOAD_HOURS, content_retention_1.REPLACED_KEEP_DAYS]));
        if (!rows.length)
            return 0;
        await this.tenantDb.runInSchema('public', (m) => (0, bunny_cleanup_queue_1.queueBunnyCleanup)(m, rows.map((r) => ({ videoId: r.id, schema, lessonId: r.lesson_id, reason: r.abandoned ? 'abandoned' : 'replaced' }))));
        return rows.length;
    }
    async deleteDue() {
        const out = { deleted: 0, failed: 0, kept: 0 };
        const due = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT bunny_video_id, schema_name, reason, attempts FROM public.bunny_video_cleanup
          WHERE state = 'waiting' AND not_before <= now()
          ORDER BY not_before LIMIT ${BATCH}`));
        for (const row of due) {
            try {
                const r = await this.handle(row);
                out[r]++;
            }
            catch (err) {
                this.logger.error(`Bunny clean-up of ${row.bunny_video_id} failed: ${err.message}`);
            }
        }
        return out;
    }
    async handle(row) {
        const id = row.bunny_video_id;
        const schema = (await this.schemaExists(row.schema_name)) ? row.schema_name : null;
        if (schema && (await this.stillInUse(schema, id, row.reason))) {
            await this.setRow(id, `state = 'kept', done_at = now()`);
            return 'kept';
        }
        const res = await this.stream.deleteVideoResult(id);
        if (res.ok) {
            await this.tenantDb.runInSchema('public', async (m) => {
                await m.query(`UPDATE public.bunny_video_cleanup SET state = 'done', done_at = now(), last_error = NULL WHERE bunny_video_id = $1`, [id]);
                await m.query(`DELETE FROM public.bunny_video_lessons WHERE bunny_video_id = $1`, [id]);
            });
            if (schema) {
                await this.tenantDb.runInSchema(schema, (m) => m.query(`UPDATE lesson_video SET bunny_purged_at = now()
              WHERE video_provider = 'bunny' AND bunny_purged_at IS NULL AND video_provider_ref LIKE '%' || $1 || '%'`, [id]));
            }
            return 'deleted';
        }
        const attempts = row.attempts + 1;
        const error = res.error ?? 'Bunny did not confirm the delete';
        if (attempts >= MAX_ATTEMPTS) {
            await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.bunny_video_cleanup SET state = 'failed', attempts = $2, last_error = $3 WHERE bunny_video_id = $1`, [id, attempts, error]));
            await this.alerts.send('Bunny video could not be deleted', `Bunny video ${id} (${row.reason}, ${row.schema_name ?? 'no workspace'}) failed ${attempts} times; last error: ${error}. ` +
                `Delete it in the Bunny portal, then set its row in public.bunny_video_cleanup to done.`);
        }
        else {
            await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.bunny_video_cleanup
              SET attempts = $2, last_error = $3, not_before = now() + make_interval(mins => $4)
            WHERE bunny_video_id = $1`, [id, attempts, error, retryDelayMinutes(attempts)]));
        }
        return 'failed';
    }
    async stillInUse(schema, id, reason) {
        const rows = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT (l.deleted_at IS NOT NULL) AS deleted
           FROM lesson_video v JOIN lessons l ON l.id = v.lesson_id
          WHERE v.video_provider = 'bunny' AND v.bunny_purged_at IS NULL AND v.video_provider_ref LIKE '%' || $1 || '%'`, [id]));
        return rows.some((r) => !r.deleted || reason !== 'lesson_deleted');
    }
    async schemaExists(schema) {
        if (!schema || !/^[a-z0-9_]+$/.test(schema))
            return false;
        const rows = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [schema]));
        return rows.length > 0;
    }
    async setRow(id, set) {
        await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.bunny_video_cleanup SET ${set} WHERE bunny_video_id = $1`, [id]));
    }
};
exports.BunnyCleanupService = BunnyCleanupService;
__decorate([
    (0, schedule_1.Cron)('*/15 * * * *', { name: 'bunny-video-cleanup' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], BunnyCleanupService.prototype, "run", null);
exports.BunnyCleanupService = BunnyCleanupService = BunnyCleanupService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(3, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_stream_service_1.BunnyStreamService,
        team_alert_service_1.TeamAlertService,
        typeorm_2.Repository])
], BunnyCleanupService);
//# sourceMappingURL=bunny-cleanup.service.js.map